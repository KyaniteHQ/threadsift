import { useCallback } from "react";

import { MICROS_PER_USD, XApiLimitsInputSchema } from "../../src/core/contract/x-api-contract.ts";
import { AI_TEXT } from "./ai-text.ts";
import { FormField } from "./FormField.tsx";
import { SettingsForm } from "./SettingsForm.tsx";
import { SwapButton } from "./SwapButton.tsx";
import { useField } from "./use-form.ts";
import type { XControls } from "./x-api-form.ts";
import { X_API_TEXT as copy } from "./x-api-text.ts";
import { saveXLimits, X_API_SETTINGS } from "./x-api.ts";

const ITEM = {
  name: "itemLimit",
  type: "text",
  autoComplete: "off",
  inputMode: "decimal",
  required: true,
} as const;

const DAY = { ...ITEM, name: "dayLimit" } as const;

export function XLimitForm({ view, changed, run, running }: Readonly<XControls>) {
  const { spend } = view;
  const item = useField(null, String(spend.itemLimitMicros / MICROS_PER_USD));
  const day = useField(null, String(spend.dayLimitMicros / MICROS_PER_USD));
  const submit = useCallback(() => {
    void run("limits", async () => {
      const input = XApiLimitsInputSchema.safeParse({
        itemLimitMicros: toMicros(item.value),
        dayLimitMicros: toMicros(day.value),
      });
      if (!input.success) return { kind: "error", text: copy.invalidLimits };
      const saved = await saveXLimits(input.data);
      changed({ ...view, spend: saved });
      return { kind: "ok", text: AI_TEXT.saved };
    });
  }, [run, changed, view, day.value, item.value]);
  return (
    <SettingsForm action={`${X_API_SETTINGS}/limits`} busy={running !== null} submit={submit}>
      <FormField field={item} label={copy.itemLimit} kind={ITEM} />
      <FormField field={day} label={copy.dayLimit} kind={DAY} />
      <div className="ai-actions">
        <SwapButton
          label={copy.saveLimits}
          busyLabel={AI_TEXT.saving}
          busy={running === "limits"}
          blocked={running !== null}
        />
      </div>
    </SettingsForm>
  );
}

function toMicros(value: string) {
  return /^\d*(?:\.\d{0,6})?$/u.test(value)
    ? Math.round(Number(value) * MICROS_PER_USD)
    : Number.NaN;
}
