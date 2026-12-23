import { useCallback, useMemo, useState } from "react";

import { filtersAt, listAddress, pathOf, withFilters } from "./address.ts";
import { NO_FILTERS, withChoice } from "./filters.ts";
import type { Choice, Filters } from "./filters.ts";
import { useRoute } from "./navigate-context.ts";
import { useAfter } from "./use-form.ts";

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
    refine(withFilters(pathOf(listed), { ...filtersAt(listed), q: own.text }), own.visit);
    setTyped({ text: own.text, visit: now().visit, waits: false });
  }, [now, own, refine]);

  useAfter(own?.waits ?? false, SEARCH_PAUSE_MS, applySearch);

  const forget = useCallback(() => {
    setTyped(null);
  }, []);

  return { own, searchText: own?.text ?? shown, search, forget };
}

export function useFilters() {
  const { address, back, now, navigate } = useRoute();
  const listed = listAddress({ address, back });
  const filters = useMemo<Filters>(() => filtersAt(listed), [listed]);
  const { own, searchText, search, forget } = useSearchText(filters.q);

  const change = useCallback(
    (next: (filters: Filters) => Filters) => {
      const entry = now();
      const from = listAddress(entry);
      const asked = filtersAt(from);
      const q = own?.visit === entry.visit ? own.text : asked.q;

      navigate(withFilters(pathOf(from), next({ ...asked, q })));
    },
    [navigate, now, own],
  );

  const choose = useCallback(
    (choice: Readonly<Choice>) => {
      change((asked) => withChoice(asked, choice));
    },
    [change],
  );

  const clear = useCallback(() => {
    forget();
    change(() => NO_FILTERS);
  }, [change, forget]);

  const clearChosen = useCallback(() => {
    change(({ q }) => ({ ...NO_FILTERS, q }));
  }, [change]);

  return { filters, searchText, choose, search, clear, clearChosen };
}
