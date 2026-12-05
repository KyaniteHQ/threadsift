import { type ChangeEvent, useState } from "react";

import {
  MICROS_PER_USD,
  XApiLimitsInputSchema,
  type XApiLimits,
} from "../../src/core/contract/x-api-contract.ts";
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

interface Draft {
  readonly previous: XApiLimits;
  readonly itemLimit?: string;
  readonly dayLimit?: string;
}

function toMicros(value: string) {
  const decimal = value.replace(",", ".");
  return /^\d*(?:\.\d{0,6})?$/u.test(decimal)
    ? Math.round(Number(decimal) * MICROS_PER_USD)
    : Number.NaN;
}

function useLimits({ view, patch, run }: Readonly<XControls>) {
  const { itemLimitMicros, dayLimitMicros } = view.spend;
  const [draft, setDraft] = useState<Draft | null>(null);
  const item = useField();
  const day = useField();
  const itemValue = draft?.itemLimit ?? String(itemLimitMicros / MICROS_PER_USD);
  const dayValue = draft?.dayLimit ?? String(dayLimitMicros / MICROS_PER_USD);
  const edit = (event: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target;
    setDraft((current) => ({
      previous: { itemLimitMicros, dayLimitMicros },
      ...current,
      [name]: value,
    }));
  };
  const submit = () => {
    void run("limits", async () => {
      const input = XApiLimitsInputSchema.safeParse({
        itemLimitMicros: toMicros(itemValue),
        dayLimitMicros: toMicros(dayValue),
      });
      const issues = input.error?.issues ?? [];
      const itemError = issues.some((issue) => issue.path[0] === "itemLimitMicros")
        ? copy.itemError
        : null;
      const dayError = issues.some((issue) => issue.path[0] === "dayLimitMicros")
        ? copy.dayError
        : null;
      item.fail(itemError, true, dayError);
      day.fail(dayError, itemError === null);
      if (!input.success) return null;
      const previous = draft?.previous ?? { itemLimitMicros, dayLimitMicros };
      const saved = await saveXLimits({ ...input.data, previous });
      setDraft(null);
      if ("reason" in saved) {
        patch({ spend: saved.settings });
        return { kind: "error", text: copy.limitsChanged };
      }
      patch({ spend: saved });
      return { kind: "ok", text: copy.savedLimits };
    });
  };
  return {
    submit,
    item: { ...item, value: itemValue, change: edit },
    day: { ...day, value: dayValue, change: edit },
  };
}

export function XLimitForm(props: Readonly<XControls>) {
  const { running } = props;
  const { submit, item, day } = useLimits(props);
  return (
    <SettingsForm
      noValidate
      action={`${X_API_SETTINGS}/limits`}
      busy={running !== null}
      submit={submit}
    >
      <p className="fld-help">{copy.limitsHelp}</p>
      <FormField field={item} label={copy.itemLimit} kind={ITEM} />
      <FormField field={day} label={copy.dayLimit} kind={DAY} />
      <div className="ai-actions">
        <SwapButton
          label={copy.saveLimits}
          busyLabel={copy.savingLimits}
          busy={running === "limits"}
          blocked={running !== null}
        />
      </div>
    </SettingsForm>
  );
}
