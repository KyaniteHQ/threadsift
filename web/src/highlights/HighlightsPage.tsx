import { useMemo } from "react";

import { HIGHLIGHTS_PAGE } from "../base/highlights-page-text.ts";
import { DEMO_TEXT } from "../base/text.ts";
import { useVisitor } from "../data/database-context.ts";
import { ContentColumn } from "../frame/ContentColumn.tsx";
import { ContentPage } from "../frame/ContentPage.tsx";
import { GRID_CLASS, NOTICE_CLASS } from "../frame/layout-class.ts";
import { TroubleLine } from "../frame/TroubleLine.tsx";
import { useHidden } from "../store/use-hidden.ts";
import { DAY_CLASS, DAY_GAP_CLASS, ENTRIES_CLASS } from "./day-class.ts";
import { HighlightDays } from "./HighlightDays.tsx";
import { useHighlightsPage } from "./use-highlights-page.ts";
import type { Ready } from "./use-highlights-page.ts";

const GHOST_WIDTHS = ["w-9/12", "w-11/12", "w-7/12", "w-10/12"] as const;

function Ghosts() {
  return (
    <div className={`${DAY_GAP_CLASS} ${GRID_CLASS}`} data-ghost>
      <output className={`block ${DAY_CLASS}`}>{HIGHLIGHTS_PAGE.loading}</output>
      <div aria-hidden="true" className={`${ENTRIES_CLASS} animate-ghost`}>
        {GHOST_WIDTHS.map((width) => (
          <div key={width}>
            <div className="h-6 w-full bg-ghost" />
            <div className={`mt-2 h-6 bg-ghost ${width}`} />
            <div className="mt-3 h-4 w-6/12 bg-ghost" />
          </div>
        ))}
      </div>
    </div>
  );
}

function Failed({ retry }: Readonly<{ retry: () => void }>) {
  return (
    <ContentColumn className={`mt-4 ${NOTICE_CLASS}`}>
      <TroubleLine text={HIGHLIGHTS_PAGE.failed} retry={retry} />
    </ContentColumn>
  );
}

function Listed({ state, loadMore }: Readonly<{ state: Ready; loadMore: () => boolean }>) {
  const hidden = useHidden();
  const visitor = useVisitor();
  const entries = useMemo(
    () => state.entries.filter(({ item }) => !hidden.has(item.id)),
    [hidden, state.entries],
  );

  return entries.length === 0 && state.next === null ? (
    <ContentColumn>
      <p className="max-w-form pt-2 text-body">
        {visitor ? DEMO_TEXT.highlights : HIGHLIGHTS_PAGE.empty}
      </p>
    </ContentColumn>
  ) : (
    <HighlightDays state={state} entries={entries} loadMore={loadMore} />
  );
}

export function HighlightsPage() {
  const { state, retry, loadMore } = useHighlightsPage();

  return (
    <ContentPage title={HIGHLIGHTS_PAGE.title} busy={state.status === "loading"}>
      {state.status === "loading" ? <Ghosts /> : null}
      {state.status === "failed" ? <Failed retry={retry} /> : null}
      {state.status === "ready" ? <Listed state={state} loadMore={loadMore} /> : null}
    </ContentPage>
  );
}
