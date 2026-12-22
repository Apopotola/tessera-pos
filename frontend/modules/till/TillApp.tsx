"use client";

import { Button, Center, Loader, Text } from "@mantine/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, organisationApi, salesApi } from "@/api";
import { brand } from "@/app/theme";
import { useApiQuery } from "@/hooks/useApiQuery";
import PinScreen from "@/modules/till/components/PinScreen";
import SellScreen from "@/modules/till/components/SellScreen";
import TillSetup from "@/modules/till/components/TillSetup";
import { endOldSession, rememberOpenShift, signInAgain } from "@/modules/till/offline/offlineSignIn";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { restoreOfflineSession, sessionExpired, userUpdated } from "@/store/slices/authSlice";
import type { AuthUser } from "@/types/auth";
import type { Shift, TillContext } from "@/types/till";
import { offlineDelete, offlineGet, offlineSet } from "@/utils/offlineStore";
import { clearTillToken, getTillToken } from "@/utils/tillDevice";

/**
 * Till flow: unpaired device → manager setup; paired → PIN-only sign-in;
 * signed in with an open shift → selling screen.
 */
export default function TillApp() {
  // Read once on mount; pairing bumps `deviceVersion` to re-read.
  const [deviceVersion, setDeviceVersion] = useState(0);
  const [hasToken, setHasToken] = useState<boolean | null>(null);
  const [shift, setShift] = useState<Shift | null>(null);
  const auth = useAppSelector((state) => state.auth);
  const dispatch = useAppDispatch();
  // Last working session on this device, used when the till starts without a connection.
  const [savedSession, setSavedSession] = useState<SavedSession | null | undefined>(undefined);

  // The till's details, so the PIN screen opens without a connection too.
  const [savedContext, setSavedContext] = useState<TillContext | null>(null);
  // Signed in with a PIN checked on this device: no server session yet (see offlineSignIn).
  const [signedInOffline, setSignedInOffline] = useState(false);

  // Production only: lets the till screen open without a connection (see public/sw.js).
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    // localStorage is only readable in the browser, after hydration.
    setHasToken(Boolean(getTillToken())); // eslint-disable-line react-hooks/set-state-in-effect
  }, [deviceVersion]);

  const fetchContext = useCallback(
    () => (hasToken ? organisationApi.tillContext() : Promise.resolve(null)),
    // deviceVersion forces a refetch after pairing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasToken, deviceVersion],
  );
  const context = useApiQuery(fetchContext);
  const unpaired = context.error instanceof ApiError && context.error.status === 403;
  const unreachable = context.error instanceof ApiError && context.error.status === 0;

  // Offline start: load the saved session once the server has proved unreachable.
  useEffect(() => {
    if (!unreachable || savedSession !== undefined) return;
    void Promise.all([offlineGet<SavedSession>(SESSION_KEY), offlineGet<TillContext>(CONTEXT_KEY)]).then(([saved, till]) => {
      setSavedSession(saved);
      setSavedContext(till);
      if (saved?.shift.isOpen) {
        dispatch(restoreOfflineSession(saved.user));
        setShift(saved.shift);
        setSignedInOffline(saved.signedInOffline ?? false);
      }
    });
  }, [unreachable, savedSession, dispatch]);

  // While the server is unreachable, keep checking so the till recovers by itself.
  const reloadContext = context.reload;
  useEffect(() => {
    if (!unreachable) return;
    const timer = window.setInterval(reloadContext, 15000);
    return () => window.clearInterval(timer);
  }, [unreachable, reloadContext]);

  // Save the working session so the till can resume selling offline after a reload.
  const userForSave = auth.user;
  // Retries clear the error and show "loading"; keep the saved context so the selling screen
  // (and its cart) stays mounted until the server answers again.
  const tillContext = context.data ?? savedSession?.context ?? savedContext;
  useEffect(() => {
    if (tillContext && shift && userForSave) {
      void offlineSet<SavedSession>(SESSION_KEY, { context: tillContext, user: userForSave, shift, signedInOffline });
      // Shift 0 is only on this device until the server opens it.
      if (shift.id) void rememberOpenShift(tillContext.till.id, shift);
    }
  }, [tillContext, shift, userForSave, signedInOffline]);
  useEffect(() => {
    if (context.data) void offlineSet<TillContext>(CONTEXT_KEY, context.data);
  }, [context.data]);

  // Someone signed out while the till was offline: end their session on the server once it answers.
  const waitingForPin = Boolean(context.data) && !shift && auth.status === "unauthenticated";
  useEffect(() => {
    if (!waitingForPin) return;
    void offlineDelete(SESSION_KEY);
    void endOldSession();
    const timer = window.setInterval(() => void endOldSession(), 15000);
    return () => window.clearInterval(timer);
  }, [waitingForPin]);

  /** The connection is back. A cashier who signed in offline is signed in on the server before anything is sent. */
  const reconnect = useCallback(async () => {
    if (!signedInOffline) return "ok" as const;
    if (!tillContext || !userForSave) return "retry" as const;
    const again = await signInAgain(tillContext, userForSave);
    if (again.result === "ok") {
      dispatch(userUpdated(again.user));
      setShift(again.shift);
      setSignedInOffline(false);
    }
    return again.result;
  }, [signedInOffline, tillContext, userForSave, dispatch]);

  useEffect(() => {
    if (unpaired) clearTillToken();
  }, [unpaired]);

  // A signed-in cashier returning to the till resumes their open shift (on a shared till, the till's one open shift).
  // Once per page load: a PIN sign-in brings its own shift.
  const resumeChecked = useRef(false);
  const userId = auth.user?.id;
  useEffect(() => {
    if (auth.status === "unauthenticated") resumeChecked.current = true;
    if (resumeChecked.current || !context.data || auth.status !== "authenticated" || !userId) return;
    let active = true;
    void endOldSession()
      .then((signedOut) => {
        if (!signedOut) return salesApi.currentShift();
        // They signed out while the till was offline: ask for a PIN, do not carry on as them.
        dispatch(sessionExpired());
        return null;
      })
      .then((current) => {
        if (active && current && (current.user?.id === userId || context.data?.policy.sharedTill)) setShift(current);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) resumeChecked.current = true;
      });
    return () => {
      active = false;
    };
  }, [context.data, auth.status, userId, dispatch]);

  const background = { background: brand.navy, minHeight: "100vh" };

  if (hasToken === null || auth.status === "idle" || auth.status === "loading" || (hasToken && context.loading && !tillContext) || (unreachable && savedSession === undefined)) {
    return (
      <Center style={background}>
        <Loader color="tessera.4" />
      </Center>
    );
  }

  if (!hasToken || unpaired) {
    return <TillSetup onPaired={() => setDeviceVersion((v) => v + 1)} />;
  }

  if (!tillContext) {
    return (
      <Center style={{ ...background, color: "white", flexDirection: "column", gap: 12 }}>
        <Text c="white">Could not reach the server. Check the connection.</Text>
        <Button variant="white" onClick={context.reload}>
          Try again
        </Button>
      </Center>
    );
  }

  if (shift && auth.status === "authenticated") {
    return (
      <SellScreen
        context={tillContext}
        shift={shift}
        signedInOffline={signedInOffline}
        reconnect={reconnect}
        onSignedOut={() => {
          // Nobody is signed in: the next cashier types their PIN, online or offline.
          setShift(null);
          setSignedInOffline(false);
          void offlineDelete(SESSION_KEY);
        }}
      />
    );
  }

  return (
    <PinScreen
      context={tillContext}
      offline={!context.data}
      onShiftStarted={(started, offline) => {
        setSignedInOffline(offline);
        setShift(started);
      }}
    />
  );
}

const SESSION_KEY = "till-session";
const CONTEXT_KEY = "till-context";

interface SavedSession {
  context: TillContext;
  user: AuthUser;
  shift: Shift;
  signedInOffline?: boolean;
}
