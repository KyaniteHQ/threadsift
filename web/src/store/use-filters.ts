import { useCallback, useMemo, useState } from "react";

import { filtersAt, libraryPath, listAddress } from "../base/address.ts";
import type { Filters } from "../base/filters.ts";
import { useRoute } from "../base/navigate-context.ts";
import { useAfter } from "../base/use-form.ts";

const SEARCH_PAUSE_MS = 200;

interface Typed {
  readonly text: string;
  readonly visit: number;
  readonly waits: boolean;
}

function useSearchText(shown: string) {
  const { visit, now, refine } = useRoute();
  const [typed, setTyped] = useState<Typed | null>(null);
  const own = typed !== null && typed.visit >= visit ? typed : null;

  const search = useCallback(
    (text: string) => {
      setTyped((was) => ({ text, visit: Math.max(was?.visit ?? visit, visit), waits: true }));
    },
    [visit],
  );

  const applySearch = useCallback(() => {
    const entry = now();

    if (own === null || entry.visit !== own.visit) return;

    const listed = listAddress(entry);
    refine(libraryPath({ ...filtersAt(listed), q: own.text }), own.visit);
    setTyped({ text: own.text, visit: now().visit, waits: false });
  }, [now, own, refine]);

  useAfter(own?.waits ?? false, SEARCH_PAUSE_MS, applySearch);

  return { searchText: own?.text ?? shown, search };
}

export function useFilters() {
  const { address, back } = useRoute();
  const listed = useMemo(() => listAddress({ address, back }), [address, back]);
  const filters = useMemo<Filters>(() => filtersAt(listed), [listed]);

  return { filters, ...useSearchText(filters.q) };
}
