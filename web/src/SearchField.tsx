import type { ChangeEvent, ReactNode, RefObject } from "react";
import { useCallback, useId } from "react";

import { SEARCH_MAX } from "../../src/core/contract/item-contract.ts";
import { Icon } from "./Icon.tsx";

type BoxProps = Readonly<{
  value: string;
  label: string;
  placeholder: string;
  field: RefObject<HTMLInputElement | null>;
  search: (text: string) => void;
}>;

function SearchBox({ value, label, placeholder, field, search }: BoxProps) {
  const id = useId();

  const type = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      search(event.target.value);
    },
    [search],
  );

  return (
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
  );
}

export function SearchField({
  children = null,
  ...box
}: BoxProps & Readonly<{ children?: ReactNode }>) {
  return (
    <search className="search">
      <div className="search-row">
        <SearchBox {...box} />
        {children}
      </div>
    </search>
  );
}
