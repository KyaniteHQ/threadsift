import { useCallback, useId, useState } from "react";
import type { ChangeEvent, ReactNode, SyntheticEvent } from "react";

import { useInSetting } from "../base/setting-context.ts";
import { FIELD_TEXT } from "../base/text.ts";
import type { FieldState } from "../base/use-form.ts";
import { useRequiredVoice } from "./FieldAnnouncer.tsx";
import { FieldTop } from "./FieldTop.tsx";
import { useSending } from "./sending-context.ts";
import { SequencedAnnouncement } from "./SequencedAnnouncement.tsx";
import { SETTING_BOX, SETTING_ERROR, SETTING_NOTE, SETTING_PROBLEM } from "./SettingParts.tsx";
import { QUIET_BUTTON } from "./SwapButton.tsx";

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
  described,
  browser,
  voice,
  left,
}: Readonly<
  Pick<FormFieldProps, "field" | "kind"> & {
    id: string;
    described: string | undefined;
    browser: BrowserCheck;
    voice: ReturnType<typeof useRequiredVoice>;
    left: FormFieldProps["left"];
  }
>) {
  const { ref, value, error, change } = field;
  const sending = useSending();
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

export interface FieldStatus {
  readonly text: string;
  readonly kind: "idle" | "note" | "problem" | "loading" | "stopped";
  readonly retry?: Readonly<{ label: string; run: () => void }>;
}

const STATUS_CLASS = {
  idle: "min-h-target",
  note: `has-[>:only-child:empty]:hidden ${SETTING_NOTE}`,
  problem: SETTING_PROBLEM,
  loading: `relative flex min-h-target items-center ${SETTING_NOTE}`,
  stopped: `flex min-h-target flex-wrap items-center gap-x-s3 ${SETTING_NOTE}`,
} as const satisfies Record<FieldStatus["kind"], string>;

function Status({ id, status }: Readonly<{ id: string; status: FieldStatus }>) {
  return (
    <SequencedAnnouncement text={status.kind === "loading" ? "" : status.text} phase={status.kind}>
      {(announced) => (
        <div key={status.kind} className={STATUS_CLASS[status.kind]} data-kind={status.kind}>
          <span id={`${id}-status`} aria-hidden={announced || undefined}>
            {status.text}
          </span>
          {status.kind === "loading" ? (
            <span className="rd-wait-line absolute inset-x-0 bottom-0" aria-hidden="true" />
          ) : null}
          {status.retry === undefined ? null : (
            <button type="button" className={QUIET_BUTTON} onClick={status.retry.run}>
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
  descriptionId?: string | undefined;
  kind: InputKind;
  children?: ReactNode;
  marked?: boolean;
  left?: () => void;
  status?: FieldStatus | undefined;
}

export function FormField({
  field,
  label,
  help,
  descriptionId,
  kind,
  children,
  marked,
  left,
  status,
}: Readonly<FormFieldProps>) {
  const id = useId();
  const inSetting = useInSetting();
  const spoken = field.error === null ? FIELD_TEXT.spoken(label) : null;
  const browser = useBrowserCheck(kind, field.value);
  const voice = useRequiredVoice(browser.missing, spoken);
  const errorId = `${id}-error`;
  const failed = field.error !== null;
  const helpId = help === undefined ? undefined : `${id}-help`;
  const statusId = status === undefined ? null : `${id}-status`;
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
          left={left}
          id={id}
          kind={kind}
          described={joined(descriptionId, helpId, statusId, reasonId, needId)}
        />
        {children}
      </div>
      {status ? <Status id={id} status={status} /> : null}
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
