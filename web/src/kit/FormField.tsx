import { useCallback, useId, useState } from "react";
import type { ChangeEvent, ReactNode, SyntheticEvent } from "react";

import { useInSetting } from "../base/setting-context.ts";
import { FIELD_TEXT } from "../base/text.ts";
import type { FieldState } from "../base/use-form.ts";
import { useRequiredVoice } from "./FieldAnnouncer.tsx";
import { FieldTop } from "./FieldTop.tsx";
import { useSending } from "./sending-context.ts";
import { SETTING_BOX, SETTING_ERROR, SETTING_NOTE } from "./SettingParts.tsx";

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
  readonly enterKeyHint?: "go" | undefined;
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
  described,
  browser,
  voice,
}: Readonly<
  Pick<FormFieldProps, "field" | "kind"> & {
    id: string;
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
      className={kind.mono === true ? "mono" : undefined}
      maxLength={kind.maxLength}
      inputMode={kind.inputMode}
      enterKeyHint={kind.enterKeyHint ?? "done"}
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
  note?: string | undefined;
  help?: string | undefined;
  descriptionId?: string | undefined;
  kind: InputKind;
  children?: ReactNode;
  marked?: boolean;
}

export function FormField({
  field,
  label,
  note,
  help,
  descriptionId,
  kind,
  children,
  marked,
}: Readonly<FormFieldProps>) {
  const id = useId();
  const inSetting = useInSetting();
  const spoken = field.error === null ? FIELD_TEXT.spoken(label) : null;
  const browser = useBrowserCheck(kind, field.value);
  const voice = useRequiredVoice(browser.missing, spoken);
  const errorId = `${id}-error`;
  const failed = field.error !== null;
  const helpId = help === undefined ? undefined : `${id}-help`;
  const noteId = note === undefined ? undefined : `${id}-note`;
  const needId = !failed && browser.missing ? `${id}-need` : null;

  const reasonId = failed && field.describeError ? errorId : null;

  return (
    <div className="fld">
      <FieldTop
        control={id}
        name={label}
        help={help}
        helpId={helpId}
        marked={marked === true && kind.required}
      />
      <div className={inSetting ? `field ${SETTING_BOX}` : "field"}>
        <Input
          field={field}
          browser={browser}
          voice={voice}
          id={id}
          kind={kind}
          described={joined(descriptionId, noteId, helpId, reasonId, needId)}
        />
        {children}
      </div>
      {note === undefined ? null : (
        <p id={noteId} className={inSetting ? SETTING_NOTE : "fld-help"}>
          {note}
        </p>
      )}
      <FieldFeedback error={field.error} errorId={errorId} needId={needId} />
    </div>
  );
}

function FieldFeedback({
  error,
  errorId,
  needId,
}: Readonly<{ error: string | null; errorId: string; needId: string | null }>) {
  const reserved = useInSetting() && needId === null;

  return (
    <>
      <p className={reserved ? SETTING_ERROR : "fld-err"} id={errorId}>
        {error}
      </p>
      {needId === null ? null : (
        <p className="fld-err" id={needId}>
          {FIELD_TEXT.required}
        </p>
      )}
    </>
  );
}

export function isMixed(kinds: ReadonlyArray<InputKind>): boolean {
  const required = kinds.filter((kind) => kind.required).length;

  return required > 0 && required < kinds.length;
}

export function RequiredLegend() {
  return <p className="fld-help">{FIELD_TEXT.legend}</p>;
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
