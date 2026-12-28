import { use, useCallback, useEffect, useId, useLayoutEffect } from "react";
import type { ChangeEvent, ReactNode, RefObject } from "react";

import { FieldVoiceContext } from "../base/field-voice-context.ts";
import { useSettingShown } from "../base/setting-context.ts";
import { joined } from "../kit/FormField.tsx";
import { CHOICE, CHOICES, NamedPart, SETTING_ERROR, SETTING_NAME } from "../kit/SettingParts.tsx";
import { checkedOrFirst } from "./use-focus-across-swap.ts";

export interface Choice {
  readonly value: string;
  readonly name: string;
  readonly detail?: string | undefined;
}

interface ChoiceListProps {
  readonly name: string;
  readonly label: string;
  readonly choices: ReadonlyArray<Choice>;
  readonly value: string;
  readonly change: (event: ChangeEvent<HTMLInputElement>) => void;
  readonly disabled: boolean;
  readonly help?: string | undefined;
  readonly error?: string | null;
  readonly inline?: boolean;
  readonly required?: boolean;
  readonly listRef: RefObject<HTMLDivElement | null>;
  readonly children?: ReactNode;
}

function useShowChecked(list: RefObject<HTMLDivElement | null>) {
  const shown = useSettingShown();

  useLayoutEffect(() => {
    const container = list.current;
    const row = container?.querySelector("input:checked")?.closest("label");

    if (shown && container && row) {
      container.scrollTo({
        top: Math.max(0, row.offsetTop + row.offsetHeight - container.clientHeight),
      });
    }
  }, [list, shown]);
}

function useFocusOnError(error: string | null, list: RefObject<HTMLDivElement | null>) {
  const announce = use(FieldVoiceContext)?.announce;

  useEffect(() => {
    if (error === null || list.current === null) return;

    if (list.current.contains(document.activeElement)) announce?.(error, true);

    checkedOrFirst(list.current)?.focus();
  }, [announce, error, list]);
}

function useUnlessDisabled(
  disabled: boolean,
  change: (event: ChangeEvent<HTMLInputElement>) => void,
) {
  return useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      if (!disabled) change(event);
    },
    [disabled, change],
  );
}

const LIST =
  "relative max-h-(--model-list-max) overflow-y-auto [scrollbar-gutter:stable] rounded-field border-(length:--field-edge) border-ctl-line aria-invalid:border-warn";

const ROW =
  "flex min-h-target cursor-pointer items-center gap-s3 px-(--field-pad) py-s1 text-body hover:underline hover:underline-offset-[0.28em] has-focus-visible:outline-2 has-focus-visible:outline-offset-[-2px] has-focus-visible:outline-acc-ink";

interface RowProps extends Pick<ChoiceListProps, "name" | "disabled" | "change"> {
  readonly inline: boolean;
}

function ChoiceRow({
  name,
  inline,
  choice,
  checked,
  disabled,
  change,
}: RowProps & { readonly choice: Choice; readonly checked: boolean }) {
  const id = useId();

  return (
    <label className={inline ? CHOICE : ROW} htmlFor={id} data-choice>
      <input
        id={id}
        type="radio"
        className={inline ? "st-in" : "m-0 flex-none"}
        name={name}
        value={choice.value}
        checked={checked}
        aria-disabled={disabled || undefined}
        onChange={change}
      />
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-s3 wrap-anywhere">
        <span>{choice.name}</span>{" "}
        {choice.detail === undefined ? null : (
          <span className="font-mono text-code text-muted">{choice.detail}</span>
        )}
      </span>
    </label>
  );
}

function ChoiceRows({
  choices,
  value,
  listRef,
  described,
  invalid,
  required,
  labelledBy,
  ...row
}: RowProps &
  Pick<ChoiceListProps, "choices" | "value" | "listRef"> &
  Readonly<{
    described: string | undefined;
    invalid: boolean;
    required: boolean;
    labelledBy: string;
  }>) {
  return (
    <div
      ref={listRef}
      className={row.inline ? CHOICES : LIST}
      data-choices
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-describedby={described}
      aria-invalid={invalid || undefined}
      aria-required={required || undefined}
    >
      {choices.map((choice) => (
        <ChoiceRow key={choice.value} {...row} choice={choice} checked={choice.value === value} />
      ))}
    </div>
  );
}
export function ChoiceList({
  name,
  label,
  choices,
  value,
  change,
  disabled,
  help,
  error,
  inline = false,
  required = false,
  listRef,
  children,
}: ChoiceListProps) {
  const id = useId();
  const helpId = help === undefined ? undefined : `${id}-help`;
  const errorId = `${id}-error`;
  const failure = error ?? null;
  const guarded = useUnlessDisabled(disabled, change);

  useShowChecked(listRef);
  useFocusOnError(failure, listRef);

  return (
    <div className="fld">
      <NamedPart name={label} help={help} helpId={helpId}>
        <span id={id} className={SETTING_NAME}>
          {label}
        </span>
      </NamedPart>
      {children}
      <ChoiceRows
        name={name}
        inline={inline}
        choices={choices}
        value={value}
        disabled={disabled}
        change={guarded}
        listRef={listRef}
        described={joined(helpId, failure === null ? null : errorId)}
        invalid={failure !== null}
        required={required}
        labelledBy={id}
      />
      {error === undefined ? null : (
        <p id={errorId} className={SETTING_ERROR}>
          {error}
        </p>
      )}
    </div>
  );
}
