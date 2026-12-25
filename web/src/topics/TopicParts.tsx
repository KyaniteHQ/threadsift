import type { RefObject } from "react";

import { useShell } from "../frame/shell-context.ts";
import { stylePartsOf } from "../frame/style-parts.ts";
import { KnownDisagreements } from "./KnownDisagreements.tsx";
import type { TopicReady } from "./topic-state.ts";
import { TopicItemsSection } from "./TopicItemsSection.tsx";
import { TopicOverview } from "./TopicOverview.tsx";
import { TopicWall } from "./TopicWall.tsx";
import type { useTopicPage } from "./use-topic-page.ts";

type Read = Readonly<ReturnType<typeof useTopicPage>>;

export function TopicHead({
  ready,
  page: { writeOverview, writeRefused },
  pane,
}: Readonly<{ ready: TopicReady; page: Read; pane: RefObject<HTMLElement | null> }>) {
  const { topicWall } = stylePartsOf(useShell().look);

  return (
    <>
      <TopicOverview overview={ready.overview} write={writeOverview} writeRefused={writeRefused} />
      {topicWall ? <TopicWall items={ready.items} pane={pane} /> : null}
    </>
  );
}

export function TopicMain({
  ready,
  loadMore,
}: Readonly<{ ready: TopicReady; loadMore: Read["loadMore"] }>) {
  return (
    <>
      <KnownDisagreements disagreements={ready.disagreements} />
      <TopicItemsSection state={ready} loadMore={loadMore} />
    </>
  );
}
