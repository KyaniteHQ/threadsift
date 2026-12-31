import { useCallback, useId, useState } from "react";
import type { ChangeEvent, ReactNode, SyntheticEvent } from "react";

import { FIELD_TEXT } from "../base/text.ts";
import type { FieldState } from "../base/use-form.ts";
import { FIELD_CLASS } from "./field-class.ts";
import { useRequiredVoice } from "./FieldAnnouncer.tsx";
import { FieldName } from "./FieldName.tsx";
import { NOTE_CLASS, PROBLEM_CLASS } from "./form-class.ts";
import { useSending } from "./sending-context.ts";

interface InputKind {
  readonly name: string;
  readonly type: "text" | "password" | "url";
  readonly required: boolean;
  readonly pattern?: string | undefined;
  readonly autoComplete: string;
  readonly mono?: true;
  readonly maxLength?: number | undefined;
  readonly inputMode?: "numeric" | "decimal" | undefined;
  readonly placeholder?: string | undefined;
}

export function joined(...parts: ReadonlyArray<string | null | undefined>): string | undefined {
  const present = parts.filter((part) => part !== null && part !== undefined);

  return present.length === 0 ? undefined : present.join(" ");
}

function checkedUnder(kind: InputKind, value: string) {
  return `${kind.type} ${String(kind.required)} ${kind.pattern ?? ""} ${value}`;
}

const UNCHECKED = { under: null, missing: false } as const;

function useBrowserCheck(kind: InputKind, value: string) {
  const [check, setCheck] = useState<{ under: string | null; missing: boolean }>(UNCHECKED);
  const rejected = check.under === checkedUnder(kind, value);
  const missing = rejected && check.missing;

  const reject = useCallback(
    (event: SyntheticEvent<HTMLInputElement>) => {
      const input = event.currentTarget;

      setCheck({ under: checkedUnder(kind, input.value), missing: input.validity.valueMissing });
    },
    [kind],
  );

  const sync = useCallback(
    (event: SyntheticEvent<HTMLInputElement>) => {
      const input = event.currentTarget;
      const invalid = input.matches(":user-invalid");
      const empty = invalid && input.validity.valueMissing;

      setCheck({ under: invalid ? checkedUnder(kind, input.value) : null, missing: empty });

      return empty;
    },
    [kind],
  );

  return { rejected, missing, reject, sync } as const;
}

type BrowserCheck = ReturnType<typeof useBrowserCheck>;

function Input({
  field,
  id,
  kind,
  padded,
  described,
  browser,
  voice,
}: Readonly<
  Pick<FormFieldProps, "field" | "kind"> & {
    id: string;
    padded: boolean;
    described: string | undefined;
    browser: BrowserCheck;
    voice: ReturnType<typeof useRequiredVoice>;
  }
>) {
  const { ref, value, error, change } = field;
  const sending = useSending();
  const { edit, blur } = useFieldEvents(browser, voice, change, field.left);

  return (
    <input
      ref={ref}
      id={id}
      name={kind.name}
      type={kind.type}
      autoComplete={kind.autoComplete}
      spellCheck={false}
      autoCapitalize="none"
      autoCorrect="off"
      className={`${FIELD_CLASS} ${kind.mono === true ? "font-code" : ""} ${padded ? "pe-20" : ""}`}
      maxLength={kind.maxLength}
      inputMode={kind.inputMode}
      placeholder={kind.placeholder}
      required={kind.required}
      readOnly={sending}
      pattern={kind.pattern}
      value={value}
      aria-invalid={error !== null || browser.rejected}
      aria-describedby={described}
      onInvalid={browser.reject}
      onBlur={blur}
      onChange={edit}
    />
  );
}

interface FormFieldProps {
  field: FieldState;
  label: string;
  help?: string | undefined;
  hint?: string | undefined;
  descriptionId?: string | undefined;
  kind: InputKind;
  children?: ReactNode;
}

export function FormField({
  field,
  label,
  help,
  hint,
  descriptionId,
  kind,
  children,
}: Readonly<FormFieldProps>) {
  const id = useId();
  const spoken = field.error === null ? FIELD_TEXT.spoken(label) : null;
  const browser = useBrowserCheck(kind, field.value);
  const voice = useRequiredVoice(browser.missing, spoken);
  const errorId = `${id}-error`;
  const failed = field.error !== null;
  const helpId = help === undefined ? undefined : `${id}-help`;
  const needId = !failed && browser.missing ? `${id}-need` : null;
  const hintId = hint === undefined ? undefined : `${id}-hint`;
  const reasonId = failed && field.describeError ? errorId : null;

  return (
    <div className="grid gap-1">
      <FieldName control={id} name={label} help={help} helpId={helpId} />
      <div className="relative">
        <Input
          field={field}
          browser={browser}
          voice={voice}
          id={id}
          kind={kind}
          padded={children !== undefined}
          described={joined(descriptionId, helpId, hintId, reasonId, needId)}
        />
        {children}
      </div>
      <FieldFeedback error={field.error} errorId={errorId} needId={needId} />
      {hint === undefined ? null : (
        <p id={hintId} className={NOTE_CLASS}>
          {hint}
        </p>
      )}
    </div>
  );
}

function FieldFeedback({
  error,
  errorId,
  needId,
}: Readonly<{ error: string | null; errorId: string; needId: string | null }>) {
  return (
    <>
      <p className={`${PROBLEM_CLASS} empty:hidden`} id={errorId}>
        {error}
      </p>
      {needId === null ? null : (
        <p className={PROBLEM_CLASS} id={needId}>
          {FIELD_TEXT.required}
        </p>
      )}
    </>
  );
}

function useFieldEvents(
  browser: BrowserCheck,
  voice: ReturnType<typeof useRequiredVoice>,
  change: FieldState["change"],
  restoreDescription: () => void,
) {
  const { sync } = browser;

  const check = useCallback(
    (event: SyntheticEvent<HTMLInputElement>) => {
      voice(sync(event));
    },
    [sync, voice],
  );

  const edit = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      check(event);
      change(event);
    },
    [check, change],
  );

  const blur = useCallback(
    (event: SyntheticEvent<HTMLInputElement>) => {
      check(event);
      restoreDescription();
    },
    [check, restoreDescription],
  );

  return { edit, blur } as const;
}
