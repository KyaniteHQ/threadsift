import { useCallback, useMemo, useState } from "react";

import { filtersAt, listAddress, pathOf, withFilters } from "../base/address.ts";
import { NO_FILTERS, withChoice } from "../base/filters.ts";
import type { Choice, Filters } from "../base/filters.ts";
import { useRoute } from "../base/navigate-context.ts";
import { useAfter } from "../base/use-form.ts";
import { useLatest } from "../base/use-latest.ts";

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
  const listed = useMemo(() => listAddress({ address, back }), [address, back]);
  const filters = useMemo<Filters>(() => filtersAt(listed), [listed]);
  const { own, searchText, search, forget } = useSearchText(filters.q);
  const latestOwn = useLatest(own);

  const change = useCallback(
    (next: (filters: Filters) => Filters) => {
      const entry = now();
      const from = listAddress(entry);
      const asked = filtersAt(from);
      const typed = latestOwn.current;
      const q = typed?.visit === entry.visit ? typed.text : asked.q;

      navigate(withFilters(pathOf(from), next({ ...asked, q })));
    },
    [latestOwn, navigate, now],
  );

  const choose = useCallback(
    (choice: Readonly<Choice>) => {
      change((asked) => withChoice(asked, choice));
    },
    [change],
  );

  const clear = useCallback(() => {
    forget();
    change(({ view }) => ({ ...NO_FILTERS, view }));
  }, [change, forget]);

  const startOver = useCallback(() => {
    forget();
    change(() => NO_FILTERS);
  }, [change, forget]);

  const clearChosen = useCallback(() => {
    change(({ view, q }) => ({ ...NO_FILTERS, view, q }));
  }, [change]);

  return { filters, searchText, choose, search, clear, startOver, clearChosen };
}
