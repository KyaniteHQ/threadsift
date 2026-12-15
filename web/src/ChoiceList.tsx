import { useCallback, useEffect, useId, useLayoutEffect } from "react";
import type { ChangeEvent, ReactNode, RefObject } from "react";

import { AssertiveNote } from "./Alert.tsx";
import { joined } from "./FormField.tsx";
import { FIELD_TEXT } from "./text.ts";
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
  readonly marked?: boolean;
  readonly required?: boolean;
  readonly listRef: RefObject<HTMLDivElement | null>;
  readonly children?: ReactNode;
}

function useShowChecked(list: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const container = list.current;
    const row = container?.querySelector("input:checked")?.closest("label");

    if (container && row) {
      container.scrollTo({
        top: Math.max(0, row.offsetTop + row.offsetHeight - container.clientHeight),
      });
    }
  }, [list]);
}

function useFocusOnError(error: string | null, list: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    if (error !== null) checkedOrFirst(list.current)?.focus();
  }, [error, list]);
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

function ChoiceRow({
  name,
  choice,
  checked,
  disabled,
  change,
}: Readonly<{
  name: string;
  choice: Choice;
  checked: boolean;
  disabled: boolean;
  change: (event: ChangeEvent<HTMLInputElement>) => void;
}>) {
  return (
    <label className="mc-row">
      <input
        type="radio"
        name={name}
        value={choice.value}
        checked={checked}
        aria-disabled={disabled || undefined}
        onChange={change}
      />
      <span className="mc-text">
        <span className="mc-name">{choice.name}</span>
        {choice.detail === undefined ? null : <span className="mc-id">{choice.detail}</span>}
      </span>
    </label>
  );
}

function ChoiceRows({
  name,
  choices,
  value,
  disabled,
  change,
  listRef,
  described,
  invalid,
  required,
  labelledBy,
}: Readonly<{
  name: string;
  choices: ReadonlyArray<Choice>;
  value: string;
  disabled: boolean;
  change: (event: ChangeEvent<HTMLInputElement>) => void;
  listRef: RefObject<HTMLDivElement | null>;
  described: string | undefined;
  invalid: boolean;
  required: boolean;
  labelledBy: string;
}>) {
  const guarded = useUnlessDisabled(disabled, change);

  return (
    <div
      ref={listRef}
      className="mc-list"
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-describedby={described}
      aria-invalid={invalid || undefined}
      aria-required={required || undefined}
    >
      {choices.map((choice) => (
        <ChoiceRow
          key={choice.value}
          name={name}
          choice={choice}
          checked={choice.value === value}
          disabled={disabled}
          change={guarded}
        />
      ))}
    </div>
  );
}

function ChoiceHead({
  id,
  label,
  marked,
  help,
  helpId,
}: Readonly<{
  id: string;
  label: string;
  marked: boolean;
  help: string | undefined;
  helpId: string | null;
}>) {
  return (
    <>
      <span className="label" id={id}>
        {label}
        {marked ? <span aria-hidden="true">{FIELD_TEXT.mark}</span> : null}
      </span>
      {helpId === null ? null : (
        <p className="fld-help" id={helpId}>
          {help}
        </p>
      )}
    </>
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
  marked = false,
  required = false,
  listRef,
  children,
}: ChoiceListProps) {
  const id = useId();
  const helpId = help === undefined ? null : `${id}-help`;
  const errorId = `${id}-error`;
  const failure = error ?? null;

  useShowChecked(listRef);
  useFocusOnError(failure, listRef);

  return (
    <div className="fld mc">
      <ChoiceHead id={id} label={label} marked={marked} help={help} helpId={helpId} />
      {children}
      <ChoiceRows
        name={name}
        choices={choices}
        value={value}
        disabled={disabled}
        change={change}
        listRef={listRef}
        described={joined(helpId, failure === null ? null : errorId)}
        invalid={failure !== null}
        required={required}
        labelledBy={id}
      />
      {error === undefined ? null : (
        <AssertiveNote className="fld-err" id={errorId}>
          {error}
        </AssertiveNote>
      )}
    </div>
  );
}
