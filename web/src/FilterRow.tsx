import type { RefObject } from "react";

import { FilterChips } from "./FilterChips.tsx";
import { FilterPanel } from "./Filters.tsx";
import type { Filtering } from "./Filters.tsx";

export function FilterRow({
  dialog,
  topics,
  filtering,
  button,
}: Readonly<{
  dialog: boolean;
  topics: boolean;
  filtering: Filtering;
  button: RefObject<HTMLButtonElement | null>;
}>) {
  if (dialog && filtering.loading) return null;

  return dialog ? (
    <FilterChips filtering={filtering} topics={topics} after={button} />
  ) : (
    <div className="rail">
      <FilterPanel topics={topics} filtering={filtering} />
    </div>
  );
}
