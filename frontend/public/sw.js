/*
 * Tessera till service worker (production builds only).
 * Lets the /till screen open without a connection: the page itself is network-first
 * (fresh when online, the cached copy when offline or when the server is slow) and Next.js build
 * assets, which are content-hashed and never change, are cache-first. Product photos (a new upload
 * gets a new name) are kept on the device too. Other API calls are never cached.
 */
const CACHE = "tessera-till-v1";
const PHOTOS = "tessera-photos-v1";
const PHOTO_PATH = "/api/v1/catalogue/product-images/";
/** How long the till page waits for the server before the cached copy opens. */
const PAGE_WAIT_MS = 3000;
const TILL_PAGE = "/till";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(TILL_PAGE))
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE && key !== PHOTOS).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

/** Cache first, for files that never change under their name. */
function cacheFirst(request, cacheName) {
  return caches.match(request).then(
    (cached) =>
      cached ||
      fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(cacheName).then((cache) => cache.put(request, copy));
        }
        return response;
      }),
  );
}

async function openTillPage(request) {
  const cached = await caches.match(TILL_PAGE);
  let late = false;
  const fresh = fetch(request).then((response) => {
    // A page that came too late is not kept: its build files were never loaded, so it could not open offline.
    if (response.ok && !late) {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(TILL_PAGE, copy));
    }
    return response;
  });
  if (!cached) return fresh;
  const waited = new Promise((resolve) => {
    setTimeout(() => {
      late = true;
      resolve(cached);
    }, PAGE_WAIT_MS);
  });
  return Promise.race([fresh.catch(() => cached), waited]);
}

// The till sends its list of product photos after each catalogue refresh: fetch the missing ones, one at a
// time so selling comes first, and drop those no longer used.
let keepingPhotos = false;
async function keepPhotos(urls) {
  if (keepingPhotos) return;
  keepingPhotos = true;
  try {
    const wanted = new Set(urls.filter((url) => url.startsWith(self.location.origin + PHOTO_PATH)));
    const cache = await caches.open(PHOTOS);
    for (const request of await cache.keys()) {
      if (!wanted.delete(request.url)) await cache.delete(request);
    }
    for (const url of wanted) {
      const response = await fetch(url);
      if (response.ok) await cache.put(url, response);
    }
  } catch {
    // Connection lost or storage full: the next refresh carries on from here.
  } finally {
    keepingPhotos = false;
  }
}

self.addEventListener("message", (event) => {
  if (event.data?.type === "keep-photos") event.waitUntil(keepPhotos(event.data.urls));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // the API is on another origin; never cached

  if (request.mode === "navigate" && url.pathname === TILL_PAGE) {
    event.respondWith(openTillPage(request));
    return;
  }

  if (url.pathname.startsWith(PHOTO_PATH)) {
    event.respondWith(cacheFirst(request, PHOTOS));
    return;
  }

  // Build assets (hashed file names): cache first.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/fonts/") || url.pathname === "/favicon.ico") {
    event.respondWith(cacheFirst(request, CACHE));
  }
});
