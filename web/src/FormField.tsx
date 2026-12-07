import {
  type ChangeEvent,
  type ReactNode,
  type SyntheticEvent,
  useCallback,
  useId,
  useState,
} from "react";

import { useRequiredVoice } from "./FieldAnnouncer.tsx";
import { SequencedAnnouncement } from "./SequencedAnnouncement.tsx";
import { FIELD_TEXT } from "./text.ts";
import type { FieldState } from "./use-form.ts";

interface InputKind {
  readonly name: string;
  readonly type: "text" | "password" | "url";
  readonly required?: boolean;
  readonly pattern?: string | undefined;
  readonly autoComplete: string;
  readonly mono?: true;
  readonly maxLength?: number | undefined;
  readonly inputMode?: "numeric" | "decimal" | undefined;
  readonly placeholder?: string | undefined;
}

export function joined(...parts: readonly (string | null | undefined)[]): string | undefined {
  const present = parts.filter((part) => part !== null && part !== undefined);

  return present.length === 0 ? undefined : present.join(" ");
}

function checkedUnder(kind: InputKind, value: string) {
  return `${kind.type} ${kind.required === true} ${kind.pattern ?? ""} ${value}`;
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
  left,
}: Readonly<{
  field: FieldState;
  id: string;
  kind: InputKind;
  described: string | undefined;
  browser: BrowserCheck;
  voice: ReturnType<typeof useRequiredVoice>;
  left: (() => void) | undefined;
}>) {
  const { ref, value, error, change } = field;
  const { edit, blur } = useFieldEvents(browser, voice, change, field.left, left);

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
      placeholder={kind.placeholder}
      required={kind.required}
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

export interface FieldStatus {
  readonly text: string;
  readonly kind: "note" | "loading" | "stopped";
  readonly retry?: Readonly<{ label: string; run: () => void }>;
}

function Status({ id, status }: Readonly<{ id: string; status: FieldStatus }>) {
  return (
    <SequencedAnnouncement text={status.kind === "loading" ? "" : status.text} phase={status.kind}>
      {(announced) => (
        <div className="fld-status" data-kind={status.kind}>
          <span
            id={`${id}-status`}
            className="fld-status-text"
            aria-hidden={announced || undefined}
          >
            {status.text}
          </span>
          {status.kind === "loading" ? <span className="rd-wait-line" aria-hidden="true" /> : null}
          {status.retry === undefined ? null : (
            <button type="button" className="btn" onClick={status.retry.run}>
              {status.retry.label}
            </button>
          )}
        </div>
      )}
    </SequencedAnnouncement>
  );
}

interface FormFieldProps {
  field: FieldState;
  label: string;
  help?: string | undefined;
  helpId?: string | undefined;
  kind: InputKind;
  children?: ReactNode;
  marked?: boolean;
  left?: () => void;
  status?: FieldStatus | undefined;
  statusAfterInput?: boolean;
}

export function FormField({
  field,
  label,
  help,
  helpId: givenHelpId,
  kind,
  children,
  marked,
  left,
  status,
  statusAfterInput = false,
}: Readonly<FormFieldProps>) {
  const id = useId();
  const spoken = field.error === null ? FIELD_TEXT.spoken(label) : null;
  const browser = useBrowserCheck(kind, field.value);
  const voice = useRequiredVoice(browser.missing, spoken);
  const errorId = `${id}-error`;
  const failed = field.error !== null;
  const helpId = help === undefined ? null : (givenHelpId ?? `${id}-help`);
  const statusId = status === undefined ? null : `${id}-status`;
  const needId = !failed && browser.missing ? `${id}-need` : null;

  const reasonId = failed && field.describeError ? errorId : null;
  const described = joined(helpId, statusId, reasonId, needId);

  return (
    <div className="fld">
      <FieldLabel id={id} label={label} marked={marked === true && kind.required === true} />
      <FieldHelp id={helpId} help={help} />
      {status && !statusAfterInput ? <Status id={id} status={status} /> : null}
      <div className="field">
        <Input
          field={field}
          browser={browser}
          voice={voice}
          left={left}
          id={id}
          kind={kind}
          described={described}
        />
        {children}
      </div>
      {status && statusAfterInput ? <Status id={id} status={status} /> : null}
      <FieldFeedback error={field.error} errorId={errorId} needId={needId} />
    </div>
  );
}

export function FieldHelp({
  id,
  help,
}: Readonly<{ id: string | null | undefined; help: string | undefined }>) {
  return help === undefined ? null : (
    <p className="fld-help" id={id ?? undefined}>
      {help}
    </p>
  );
}

function FieldFeedback({
  error,
  errorId,
  needId,
}: Readonly<{ error: string | null; errorId: string; needId: string | null }>) {
  return (
    <>
      <p className="fld-err" id={errorId}>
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

export function isMixed(kinds: readonly InputKind[]): boolean {
  const required = kinds.filter((kind) => kind.required === true).length;

  return required > 0 && required < kinds.length;
}

export function RequiredLegend() {
  return <p className="fld-help">{FIELD_TEXT.legend}</p>;
}

function FieldLabel({
  id,
  label,
  marked,
}: Readonly<{ id: string; label: string; marked: boolean }>) {
  return (
    <label className="label" htmlFor={id}>
      {label}
      {marked ? <span aria-hidden="true">{FIELD_TEXT.mark}</span> : null}
    </label>
  );
}

function useFieldEvents(
  browser: BrowserCheck,
  voice: ReturnType<typeof useRequiredVoice>,
  change: FieldState["change"],
  restoreDescription: () => void,
  left: (() => void) | undefined,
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
      left?.();
    },
    [check, left, restoreDescription],
  );

  return { edit, blur } as const;
}
