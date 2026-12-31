import { HIGHLIGHTS_PAGE } from "../base/highlights-page-text.ts";
import { DEMO_TEXT } from "../base/text.ts";
import { Ghosts } from "../frame/Ghosts.tsx";
import { EmptyState } from "../kit/EmptyState.tsx";
import { HighlightsList } from "./HighlightsList.tsx";
import type { ListedProps } from "./HighlightsList.tsx";
import { LoadingHighlights } from "./LoadingHighlights.tsx";
import type { Ready, Shown } from "./use-highlights-page.ts";

function LoadedEntries({ state, ...listed }: Readonly<ListedProps & { state: Ready }>) {
  return state.counts.total === 0 ? (
    <EmptyState
      heading={HIGHLIGHTS_PAGE.emptyHeading}
      demoLine={DEMO_TEXT.highlights}
      line={HIGHLIGHTS_PAGE.emptyLine}
      link="library"
    />
  ) : (
    <HighlightsList state={state} {...listed} />
  );
}

export function HighlightsBody({ state, ...listed }: Readonly<ListedProps & { state: Shown }>) {
  return state.status === "loading" ? (
    <Ghosts label={HIGHLIGHTS_PAGE.loading}>
      <LoadingHighlights />
    </Ghosts>
  ) : (
    <LoadedEntries state={state} {...listed} />
  );
}
