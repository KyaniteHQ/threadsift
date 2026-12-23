import type { ChangeEvent, RefObject } from "react";
import { useCallback, useId } from "react";

import { SEARCH_MAX } from "../../src/core/contract/item-contract.ts";
import { Icon } from "./Icon.tsx";

type SearchFieldProps = Readonly<{
  value: string;
  label: string;
  placeholder: string;
  field: RefObject<HTMLInputElement | null>;
  search: (text: string) => void;
}>;

export function SearchField({ value, label, placeholder, field, search }: SearchFieldProps) {
  const id = useId();

  const type = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      search(event.target.value);
    },
    [search],
  );

  return (
    <search className="search">
      <label className="field" htmlFor={id}>
        <span className="vh">{label}</span>
        <Icon name="search" className="ic" />
        <input
          ref={field}
          id={id}
          type="search"
          placeholder={placeholder}
          autoComplete="off"
          enterKeyHint="search"
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          maxLength={SEARCH_MAX}
          value={value}
          onChange={type}
        />
      </label>
    </search>
  );
}
