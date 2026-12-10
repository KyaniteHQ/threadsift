import type { IndexTopic, TopicIndex } from "../../src/core/contract/topic-index-contract.ts";
import { INDEX_PAGE, indexHeadLabel } from "./index-text.ts";
import { IndexRow } from "./IndexRow.tsx";
import { ListPage } from "./ListPage.tsx";
import type { Listing } from "./ListPage.tsx";
import { useIndexPage } from "./use-index-page.ts";

const LISTING: Listing<TopicIndex, IndexTopic> = {
  text: INDEX_PAGE,
  focus: ".rl-open",
  head: ({ total }) => indexHeadLabel(total),
  emptyLine: () => INDEX_PAGE.emptyLine,
  emptyLink: () => "library",
  rows: ({ topics }) => topics,
};

function draw(topic: IndexTopic) {
  return <IndexRow key={topic.key} topic={topic} />;
}

export function IndexPage() {
  const source = useIndexPage();

  return <ListPage source={source} listing={LISTING} draw={draw} />;
}
