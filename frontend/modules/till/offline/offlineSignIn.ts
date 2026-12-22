import { ApiError, authApi, salesApi } from "@/api";
import type { AuthUser } from "@/types/auth";
import type { QueuedEntry, Shift, TillContext } from "@/types/till";
import { offlineDelete, offlineGet, offlineSet } from "@/utils/offlineStore";

/**
 * PIN sign-in while the till is offline.
 *
 * After a normal sign-in the till keeps a keyed fingerprint of the PIN (never the PIN) with the
 * cashier's details. The key is created on this device and cannot be read out of the browser, so a
 * copied fingerprint is useless elsewhere. A PIN works offline for OFFLINE_PIN_DAYS after the cashier
 * last signed in here online.
 *
 * An offline sign-in opens no server session. When the connection is back the cashier is signed in on
 * the server first, and only then are sales sent, so they are never recorded under somebody else.
 */
const OFFLINE_PIN_DAYS = 7;
const MAX_TRIES = 5;
const WAIT_MINUTES = 5;

const KEY = "pin-key";
const TRIES = "pin-tries";
const SIGNED_OUT = "signed-out-offline";
const pinsKey = (tillId: number) => `pins:${tillId}`;
const shiftKey = (tillId: number) => `open-shift:${tillId}`;
const sinceKey = (tillId: number) => `offline-since:${tillId}`;

interface SavedPin {
  user: AuthUser;
  fingerprint: string;
  savedAt: number;
}

interface OfflineSince {
  userId: number;
  name: string;
  at: string;
}

async function fingerprint(tillId: number, userId: number, pin: string): Promise<string> {
  let key = await offlineGet<CryptoKey>(KEY);
  if (!key) {
    key = await crypto.subtle.generateKey({ name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    await offlineSet(KEY, key);
  }
  const bytes = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${tillId}:${userId}:${pin}`));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** After an online sign-in: this cashier can use the same PIN here when the connection drops. */
export async function rememberPin(context: TillContext, user: AuthUser, pin: string): Promise<void> {
  try {
    const allowed = new Set(context.cashiers.map((c) => c.id));
    const others = ((await offlineGet<SavedPin[]>(pinsKey(context.till.id))) ?? []).filter((p) => p.user.id !== user.id && allowed.has(p.user.id));
    await offlineSet(pinsKey(context.till.id), [...others, { user, fingerprint: await fingerprint(context.till.id, user.id, pin), savedAt: Date.now() }]);
  } catch {
    // No secure storage in this browser: signing in just keeps needing the connection.
  }
}

async function findPin(tillId: number, pin: string): Promise<SavedPin | null> {
  try {
    for (const saved of (await offlineGet<SavedPin[]>(pinsKey(tillId))) ?? []) {
      if (saved.fingerprint === (await fingerprint(tillId, saved.user.id, pin))) return saved;
    }
  } catch {
    // Treated as not known here.
  }
  return null;
}

/** The server refused this PIN (changed, or the person may no longer sell here), so it must not work offline either. */
export async function forgetPin(tillId: number, pin: string): Promise<void> {
  const refused = await findPin(tillId, pin);
  if (!refused) return;
  const saved = (await offlineGet<SavedPin[]>(pinsKey(tillId))) ?? [];
  await offlineSet(pinsKey(tillId), saved.filter((p) => p.user.id !== refused.user.id));
}

/** The PIN of the cashier signed in offline, kept in memory only, to sign them in on the server when it is back. */
let heldPin: string | null = null;

/** Checks the PIN on this device. Throws an Error with the message for the cashier when it is refused. */
export async function signInOffline(context: TillContext, pin: string): Promise<{ user: AuthUser; shift: Shift }> {
  const { till } = context;
  const now = Date.now();
  const tries = await offlineGet<{ count: number; until: number }>(TRIES);
  if (tries && tries.until > now) throw new Error(`Too many wrong PINs. Wait ${WAIT_MINUTES} minutes and try again.`);

  const saved = await findPin(till.id, pin);
  if (!saved) {
    const count = (tries?.count ?? 0) + 1;
    await offlineSet(TRIES, count >= MAX_TRIES ? { count: 0, until: now + WAIT_MINUTES * 60_000 } : { count, until: 0 });
    throw new Error("Wrong PIN, or you have not signed in on this till before. The till is offline, so a first sign-in must wait for the connection.");
  }
  await offlineDelete(TRIES);

  if (now - saved.savedAt > OFFLINE_PIN_DAYS * 86_400_000 || !context.cashiers.some((c) => c.id === saved.user.id)) {
    throw new Error(`You have not signed in on this till for ${OFFLINE_PIN_DAYS} days, so this sign-in needs the connection.`);
  }

  const open = await offlineGet<Shift>(shiftKey(till.id));
  if (open && open.user?.id !== saved.user.id && !context.policy.sharedTill) {
    throw new Error(`${till.name} already has an open shift for ${open.user?.name ?? "another cashier"}. They must end it first.`);
  }

  const since = await offlineGet<OfflineSince>(sinceKey(till.id));
  if (!since) await offlineSet<OfflineSince>(sinceKey(till.id), { userId: saved.user.id, name: saved.user.name, at: new Date(now).toISOString() });
  heldPin = pin;

  return { user: saved.user, shift: open ?? shiftStartedOffline(context, saved.user, new Date(now).toISOString()) };
}

/** Stands in until the server opens the real shift; everything that needs a shift id waits for the connection. */
function shiftStartedOffline({ till }: TillContext, user: AuthUser, openedAt: string): Shift {
  return {
    id: 0,
    tillId: till.id,
    branchId: till.branchId,
    user: { id: user.id, name: user.name },
    openingFloatCents: till.defaultFloatCents,
    openedAt,
    closedAt: null,
    isOpen: true,
    expectedCashCents: null,
    countedCashCents: null,
    varianceCents: null,
    dropsCents: 0,
    payoutsCents: 0,
    countBreakdown: null,
    varianceReason: null,
    reviewedAt: null,
    reviewNote: null,
  };
}

/** Starts or resumes the shift on the server, from the time the till was first signed in to offline (if it was). */
export async function startServerShift(context: TillContext, user: AuthUser): Promise<Shift> {
  const { till, policy } = context;
  const since = await offlineGet<OfflineSince>(sinceKey(till.id));
  const mine = since && (since.userId === user.id || policy.sharedTill);
  if (since && !mine) {
    // Opening somebody else's shift now would shut out the sales this cashier made offline.
    const queue = (await offlineGet<QueuedEntry[]>(`queue:${till.id}`)) ?? [];
    if (queue.some((q) => q.kind === "sale" && q.userId === since.userId)) {
      throw new ApiError(`${since.name} has offline sales on this till that are not sent yet. ${since.name} must sign in first.`, 422);
    }
  }
  const shift = await salesApi.startShift(undefined, mine ? since.at : undefined);
  await offlineDelete(sinceKey(till.id));
  return shift;
}

export type Reconnected = { result: "ok"; user: AuthUser; shift: Shift } | { result: "retry" | "pin" };

/** The connection is back: sign the offline cashier in on the server. "pin": they must type it (page reloaded, or PIN refused). */
export async function signInAgain(context: TillContext, expected: AuthUser): Promise<Reconnected> {
  if (!heldPin) return { result: "pin" };
  const pin = heldPin;
  try {
    const user = await authApi.pinLogin(pin);
    if (user.id !== expected.id) throw new ApiError("This PIN now belongs to somebody else.", 401);
    const shift = await startServerShift(context, user);
    await signedInOnServer(context, user, pin);
    return { result: "ok", user, shift };
  } catch (e) {
    if (e instanceof ApiError && (e.status === 0 || e.status === 429 || e.status >= 500)) return { result: "retry" };
    if (e instanceof ApiError && e.status === 401) await forgetPin(context.till.id, pin);
    heldPin = null;
    return { result: "pin" };
  }
}

/** Every successful sign-in on the server: it replaces whatever session this browser had. */
export async function signedInOnServer(context: TillContext, user: AuthUser, pin: string): Promise<void> {
  heldPin = null;
  await Promise.all([offlineDelete(SIGNED_OUT), offlineDelete(TRIES), rememberPin(context, user, pin)]);
}

/** Signed out while offline: the server still has the old session, so it is ended as soon as it can be reached. */
export async function signOutOffline(): Promise<void> {
  heldPin = null;
  await offlineSet(SIGNED_OUT, true);
}

let ending: Promise<boolean> | null = null;

/** Ends a session left open by an offline sign-out. True when there was one (it must not be resumed). */
export function endOldSession(): Promise<boolean> {
  ending ??= (async () => {
    if (!(await offlineGet<boolean>(SIGNED_OUT))) return false;
    try {
      await authApi.logout();
    } catch (e) {
      if (!(e instanceof ApiError) || e.status === 0 || e.status >= 500) return true; // still to do
    }
    await offlineDelete(SIGNED_OUT);
    return true;
  })().finally(() => {
    ending = null;
  });
  return ending;
}

/** The till's open shift, remembered after the cashier signs out so an offline sign-in resumes it. */
export const rememberOpenShift = (tillId: number, shift: Shift) => offlineSet(shiftKey(tillId), shift);
export const forgetOpenShift = (tillId: number) => offlineDelete(shiftKey(tillId));
