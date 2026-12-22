"use client";

import { ActionIcon, Button, Group, NumberInput, Stack, Text } from "@mantine/core";
import { randomId } from "@mantine/hooks";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { inventoryApi, purchasingApi } from "@/api";
import VariantPicker, { type PickedVariant } from "@/modules/inventory/components/VariantPicker";
import { centsToKes } from "@/utils/money";

export interface LineRow {
  key: string;
  variant: PickedVariant | null;
  quantity: number | string;
  unitCostKes: number | string;
}

export const newLine = (): LineRow => ({ key: randomId(), variant: null, quantity: 1, unitCostKes: "" });

interface LineItemsEditorProps {
  lines: LineRow[];
  onChange: (lines: LineRow[]) => void;
  /** Show a unit cost column (opening / found stock). */
  withCost?: boolean;
  costRequired?: boolean;
  /** Overrides the cost column label, e.g. "Unit cost excl. VAT (KES)". */
  costLabel?: string;
  errors?: Record<string, string>;
  /** With a location, each picked item shows what is on hand there and what it will be after this change. */
  onHandAt?: { locationId: number | null; direction: 1 | -1 };
}

/** Item + quantity rows shared by adjustment and transfer forms. */
export default function LineItemsEditor({ lines, onChange, withCost, costRequired, costLabel, errors = {}, onHandAt }: LineItemsEditorProps) {
  const update = (index: number, patch: Partial<LineRow>) => onChange(lines.map((line, i) => (i === index ? { ...line, ...patch } : line)));

  // On hand per "location:variant", fetched once per pair.
  const [onHand, setOnHand] = useState<Record<string, number>>({});
  const onHandLocation = onHandAt?.locationId ?? null;
  const variantIds = lines.map((l) => l.variant?.id).filter((id): id is number => id !== undefined).join(",");
  useEffect(() => {
    if (!onHandLocation || !variantIds) return;
    for (const id of variantIds.split(",").map(Number)) {
      const key = `${onHandLocation}:${id}`;
      inventoryApi
        .balance(onHandLocation, id)
        .then(({ quantity }) => setOnHand((now) => (key in now ? now : { ...now, [key]: quantity })))
        .catch(() => undefined); // the hint is a convenience; the form still works without it
    }
  }, [onHandLocation, variantIds]);
  const onHandHint = (line: LineRow) => {
    if (!onHandAt || !onHandLocation || !line.variant) return null;
    const now = onHand[`${onHandLocation}:${line.variant.id}`];
    if (now === undefined) return null;
    const after = now + onHandAt.direction * (Number(line.quantity) || 0);
    return `On hand ${now} → ${after} after this`;
  };

  // Picking an item fills its cost with the last buying price; the storekeeper can still change it.
  const latest = useRef({ lines, onChange });
  useEffect(() => {
    latest.current = { lines, onChange };
  });
  const pick = (index: number, variant: PickedVariant | null) => {
    update(index, { variant });
    const { key } = lines[index];
    if (!withCost || !variant) return;
    purchasingApi
      .buyingCost(variant.id)
      .then(({ unitCostCents }) => {
        if (!unitCostCents) return;
        const { lines: now, onChange: change } = latest.current;
        change(now.map((l) => (l.key === key && l.variant?.id === variant.id && l.unitCostKes === "" ? { ...l, unitCostKes: centsToKes(unitCostCents) } : l)));
      })
      .catch(() => undefined); // no suggestion: the storekeeper types the cost
  };

  return (
    <Stack gap="xs">
      {lines.map((line, index) => (
        <Group key={line.key} align="flex-start" wrap="nowrap" gap="xs">
          <div style={{ flex: 1 }}>
            <VariantPicker
              label={index === 0 ? "Item" : undefined}
              value={line.variant}
              onChange={(variant) => pick(index, variant)}
              error={errors[`lines.${index}.variantId`]}
            />
            {onHandHint(line) && (
              <Text size="xs" c="dimmed" mt={4}>
                {onHandHint(line)}
              </Text>
            )}
          </div>
          <NumberInput
            label={index === 0 ? "Qty" : undefined}
            w={90}
            min={1}
            value={line.quantity}
            onChange={(quantity) => update(index, { quantity })}
            error={errors[`lines.${index}.quantity`]}
          />
          {withCost && (
            <NumberInput
              label={index === 0 ? (costLabel ?? `Unit cost (KES)${costRequired ? "" : " — optional"}`) : undefined}
              w={170}
              min={0}
              decimalScale={2}
              thousandSeparator=","
              value={line.unitCostKes}
              onChange={(unitCostKes) => update(index, { unitCostKes })}
              error={errors[`lines.${index}.unitCostCents`]}
            />
          )}
          <ActionIcon
            variant="subtle"
            color="red"
            mt={index === 0 ? 26 : 4}
            disabled={lines.length === 1}
            onClick={() => onChange(lines.filter((_, i) => i !== index))}
            aria-label="Remove line"
          >
            <IconTrash size={16} />
          </ActionIcon>
        </Group>
      ))}
      {errors.lines && (
        <Text c="red" size="sm">
          {errors.lines}
        </Text>
      )}
      <Button variant="light" size="xs" w="fit-content" leftSection={<IconPlus size={14} />} onClick={() => onChange([...lines, newLine()])}>
        Add item
      </Button>
    </Stack>
  );
}
