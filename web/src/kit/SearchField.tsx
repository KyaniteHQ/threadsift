import type { ChangeEvent, KeyboardEvent, RefObject } from "react";
import { useCallback, useId } from "react";

import { SEARCH_MAX } from "../../../src/core/contract/item-contract.ts";
import { clearOnEscape } from "../base/clear-on-escape.ts";
import { CLEAR_SEARCH } from "../base/text.ts";
import { Icon } from "./Icon.tsx";

type SearchFieldProps = Readonly<{
  value: string;
  label: string;
  placeholder: string;
  field: RefObject<HTMLInputElement | null>;
  shortcut?: string;
  search: (text: string) => void;
}>;

export function SearchField({
  value,
  label,
  placeholder,
  field,
  shortcut,
  search,
}: SearchFieldProps) {
  const id = useId();

  const type = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      search(event.target.value);
    },
    [search],
  );

  const clear = useCallback(() => {
    search("");
    field.current?.focus();
  }, [field, search]);

  const escape = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      clearOnEscape(event, clear);
    },
    [clear],
  );

  return (
    <search className="lined search">
      <label className="vh" htmlFor={id}>
        {label}
      </label>
      <input
        ref={field}
        id={id}
        type="search"
        aria-keyshortcuts={shortcut}
        placeholder={placeholder}
        autoComplete="off"
        enterKeyHint="search"
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        maxLength={SEARCH_MAX}
        value={value}
        onChange={type}
        onKeyDown={escape}
      />
      {value === "" ? null : (
        <button type="button" className="lined-x" aria-label={CLEAR_SEARCH} onClick={clear}>
          <Icon name="close" className="ic ic-s" />
        </button>
      )}
    </search>
  );
}
