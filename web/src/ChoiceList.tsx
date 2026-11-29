import {
  type ChangeEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
} from "react";

import { joined } from "./FormField.tsx";
import { FIELD_TEXT } from "./text.ts";

export interface Choice {
  readonly value: string;
  readonly name: string;
  readonly detail?: string | undefined;
}

interface ChoiceListProps {
  readonly name: string;
  readonly label: string;
  readonly choices: readonly Choice[];
  readonly value: string;
  readonly change: (event: ChangeEvent<HTMLInputElement>) => void;
  readonly disabled: boolean;
  readonly help?: string | undefined;
  readonly error?: string | null;
  readonly marked?: boolean;
  readonly listRef: RefObject<HTMLDivElement | null>;
  readonly children?: ReactNode;
}

function useShowChecked(list: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const container = list.current;
    const checked = container?.querySelector("input:checked")?.closest("label");

    if (container && checked) container.scrollTo({ top: checked.offsetTop - container.offsetTop });
  }, [list]);
}

function useFocusOnError(error: string | null, list: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    if (error === null) return;

    const choice = list.current?.querySelector<HTMLInputElement>("input:checked, input");

    choice?.focus();
  }, [error, list]);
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
        onChange={disabled ? undefined : change}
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
  labelledBy,
}: Readonly<{
  name: string;
  choices: readonly Choice[];
  value: string;
  disabled: boolean;
  change: (event: ChangeEvent<HTMLInputElement>) => void;
  listRef: RefObject<HTMLDivElement | null>;
  described: string | undefined;
  invalid: boolean;
  labelledBy: string;
}>) {
  return (
    <div
      ref={listRef}
      className="mc-list"
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-describedby={described}
      aria-invalid={invalid || undefined}
    >
      {choices.map((choice) => (
        <ChoiceRow
          key={choice.value}
          name={name}
          choice={choice}
          checked={choice.value === value}
          disabled={disabled}
          change={change}
        />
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
  error = null,
  marked = false,
  listRef,
  children,
}: ChoiceListProps) {
  const id = useId();
  const helpId = help === undefined ? null : `${id}-help`;
  const errorId = `${id}-error`;

  useShowChecked(listRef);
  useFocusOnError(error, listRef);

  return (
    <div className="fld mc">
      <span className="label" id={id}>
        {label}
        {marked ? <span aria-hidden="true">{FIELD_TEXT.mark}</span> : null}
      </span>
      {helpId === null ? null : (
        <p className="fld-help" id={helpId}>
          {help}
        </p>
      )}
      {children}
      <ChoiceRows
        name={name}
        choices={choices}
        value={value}
        disabled={disabled}
        change={change}
        listRef={listRef}
        described={joined(helpId, error === null ? null : errorId)}
        invalid={error !== null}
        labelledBy={id}
      />
      <p className="fld-err" id={errorId} role="alert">
        {error}
      </p>
    </div>
  );
}
