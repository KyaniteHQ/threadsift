import { useState } from "react";
import type { ChangeEvent } from "react";

import {
  maxSpendBefore,
  MICROS_PER_USD,
  XApiLimitsInputSchema,
} from "../../../src/core/contract/x-api-contract.ts";
import type { XApiLimits } from "../../../src/core/contract/x-api-contract.ts";
import { filled } from "../base/filled.ts";
import { useField } from "../base/use-form.ts";
import { CHECK_MIN, checkLimitHelp, X_API_TEXT as copy, dayHelp } from "../base/x-api-text.ts";
import { PROBLEM_CLASS } from "../kit/form-class.ts";
import { FormField } from "../kit/FormField.tsx";
import { SettingsActions, SettingsForm } from "../kit/SettingsForm.tsx";
import type { ActionButton } from "../kit/use-settings-action.ts";
import type { XAction, XControls } from "./x-api-form.ts";
import { saveXLimits, X_API_SETTINGS } from "./x-api.ts";

const ITEM = {
  name: "itemLimit",
  type: "text",
  autoComplete: "off",
  inputMode: "decimal",
  required: true,
} as const;
const DAY = { ...ITEM, name: "dayLimit" } as const;
const CHECK = { ...ITEM, name: "checkLimit" } as const;

interface Draft {
  readonly previous: XApiLimits;
  readonly itemLimit?: string;
  readonly dayLimit?: string;
  readonly checkLimit?: string;
}

function limitsOf({
  itemLimitMicros,
  dayLimitMicros,
  checkLimitMicros,
}: Readonly<XApiLimits>): XApiLimits {
  return { itemLimitMicros, dayLimitMicros, checkLimitMicros };
}

function toMicros(value: string) {
  const decimal = value.replace(",", ".");
  return /^\d*(?:\.\d{0,6})?$/u.test(decimal)
    ? Math.round(Number(decimal) * MICROS_PER_USD)
    : Number.NaN;
}

function limitErrors(issues: ReadonlyArray<{ readonly path: ReadonlyArray<PropertyKey> }>) {
  const has = (name: string) => issues.some((issue) => issue.path[0] === name);

  return {
    itemError: has("itemLimitMicros") ? copy.itemError : null,
    dayError: has("dayLimitMicros") ? copy.dayError : null,
    checkError: has("checkLimitMicros") ? filled(copy.checkError, { checkMin: CHECK_MIN }) : null,
  };
}

function useLimits({ view, patch, run }: Readonly<XControls>) {
  const { itemLimitMicros, dayLimitMicros, checkLimitMicros } = view.spend;
  const current = limitsOf(view.spend);
  const [draft, setDraft] = useState<Draft | null>(null);
  const item = useField();
  const day = useField();
  const check = useField();
  const itemValue = draft?.itemLimit ?? String(itemLimitMicros / MICROS_PER_USD);
  const dayValue = draft?.dayLimit ?? String(dayLimitMicros / MICROS_PER_USD);
  const checkValue = draft?.checkLimit ?? String(checkLimitMicros / MICROS_PER_USD);
  const edit = (event: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target;
    setDraft((held) => ({ previous: current, ...held, [name]: value }));
  };
  const submit = () => {
    void run("limits", async () => {
      const input = XApiLimitsInputSchema.safeParse({
        itemLimitMicros: toMicros(itemValue),
        dayLimitMicros: toMicros(dayValue),
        checkLimitMicros: toMicros(checkValue),
      });
      const { itemError, dayError, checkError } = limitErrors(input.error?.issues ?? []);
      item.fail(itemError, true, dayError);
      day.fail(dayError, itemError === null);
      check.fail(checkError, itemError === null && dayError === null);
      if (!input.success) return null;
      const saved = await saveXLimits({ ...input.data, previous: draft?.previous ?? current });
      if ("reason" in saved) {
        setDraft((held) =>
          held === null ? null : { ...held, previous: limitsOf(saved.settings) },
        );
        patch({ spend: saved.settings });
        return { kind: "error", text: copy.limitsChanged };
      }
      setDraft(null);
      patch({ spend: saved });
      return { kind: "ok", text: copy.savedLimits };
    });
  };
  return {
    submit,
    item: { ...item, value: itemValue, change: edit },
    day: { ...day, value: dayValue, change: edit },
    check: { ...check, value: checkValue, change: edit },
  };
}

const SAVE_LIMITS: ReadonlyArray<ActionButton<XAction>> = [
  {
    action: "limits",
    label: copy.saveLimits,
    busyLabel: copy.savingLimits,
    blocked: false,
    tone: "plain",
  },
];

function readsWait({ today, dayLimitMicros, itemLimitMicros }: XControls["view"]["spend"]) {
  return today.micros > maxSpendBefore(dayLimitMicros, itemLimitMicros);
}

export function XLimitForm(props: Readonly<XControls>) {
  const { running, view } = props;
  const { submit, item, day, check } = useLimits(props);
  return (
    <SettingsForm
      noValidate
      action={`${X_API_SETTINGS}/limits`}
      busy={running !== null}
      submit={submit}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <FormField field={item} label={copy.itemLimit} kind={ITEM} help={copy.itemHelp} />
        <FormField field={day} label={copy.dayLimit} kind={DAY} help={dayHelp(view.spend)} />
      </div>
      {readsWait(view.spend) ? <p className={PROBLEM_CLASS}>{copy.readsWait}</p> : null}
      <FormField
        field={check}
        label={copy.checkLimit}
        kind={CHECK}
        help={checkLimitHelp(view.spend)}
      />
      <SettingsActions running={running} buttons={SAVE_LIMITS} />
    </SettingsForm>
  );
}
