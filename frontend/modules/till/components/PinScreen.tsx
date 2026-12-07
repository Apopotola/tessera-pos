"use client";

import { Anchor, Group, Stack, Text } from "@mantine/core";
import { IconClock } from "@tabler/icons-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { ApiError, salesApi } from "@/api";
import { brand } from "@/app/theme";
import PinPad, { PIN_LENGTH, usePinEntry } from "@/modules/till/components/PinPad";
import TillHeader from "@/modules/till/components/TillHeader";
import { useAppDispatch } from "@/store/hooks";
import { pinLogin } from "@/store/slices/authSlice";
import type { Shift, TillContext } from "@/types/till";
import { formatKes } from "@/utils/money";
import classes from "../Till.module.css";

interface PinScreenProps {
  context: TillContext;
  onShiftStarted: (shift: Shift) => void;
}

/** Cashiers sign in with their PIN alone (no list of names on screen), then start or resume their shift. */
export default function PinScreen({ context, onShiftStarted }: PinScreenProps) {
  const dispatch = useAppDispatch();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { pin, press: pressKey, reset } = usePinEntry(busy);
  const press = useCallback(
    (key: string) => {
      setError(null);
      pressKey(key);
    },
    [pressKey],
  );

  const submit = useCallback(async () => {
    if (pin.length !== PIN_LENGTH || busy) return;
    setBusy(true);
    const result = await dispatch(pinLogin({ pin }));

    if (pinLogin.rejected.match(result)) {
      setError(result.payload ?? "Wrong PIN. Try again.");
      reset();
      setBusy(false);
      return;
    }

    try {
      onShiftStarted(await salesApi.startShift());
    } catch (e) {
      setError(e instanceof ApiError ? (Object.values(e.fieldErrors)[0]?.[0] ?? e.message) : "Could not start the shift.");
      reset();
      setBusy(false);
    }
  }, [busy, dispatch, onShiftStarted, pin, reset]);

  return (
    <div className={classes.split}>
      <section className={classes.main} style={{ background: brand.navy }}>
        <div className={classes.photo} aria-hidden="true" />
        <TillHeader context={context} onDark />

        <h1 className={`tessera-display ${classes.heading}`}>Enter your PIN</h1>

        {context.cashiers.length === 0 ? (
          <Text c="gray.4">
            Nobody can sign in here yet. A manager must give staff the Cashier role, this branch and a PIN in Users & roles.
          </Text>
        ) : (
          <Text c="gray.4">Type your {PIN_LENGTH}-digit PIN to sign in. Keep it to yourself: every sale is recorded under your name.</Text>
        )}

        <Group className={classes.footer} gap="sm" justify="space-between">
          <Group gap="sm">
            <IconClock size={18} color={brand.amber} />
            <Text c="gray.3" size="sm">
              Opening float {formatKes(context.till.defaultFloatCents)}
            </Text>
          </Group>
          <Anchor component={Link} href="/login" c="gray.5" size="sm">
            Back office
          </Anchor>
        </Group>
      </section>

      <section className={classes.side} style={{ background: brand.navyRaised }}>
        <Stack align="center" gap="xs" w="100%" maw={380}>
          <Text c="gray.5" size="sm">
            Enter your {PIN_LENGTH}-digit PIN
          </Text>
          <PinPad pin={pin} press={press} onSubmit={() => void submit()} busy={busy} error={error} submitLabel={context.policy.sharedTill ? "Sign in" : "Start shift"} />
        </Stack>
      </section>
    </div>
  );
}
