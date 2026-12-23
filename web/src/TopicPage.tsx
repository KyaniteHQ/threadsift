import { KnownDisagreements } from "./KnownDisagreements.tsx";
import { Skeleton } from "./ListBody.tsx";
import { MissingPage } from "./MissingPage.tsx";
import { PageFrame } from "./PageFrame.tsx";
import { RetryNotice } from "./RetryRegions.tsx";
import type { Route } from "./routing.ts";
import { titleOf } from "./screens.ts";
import { TOPIC_PAGE } from "./topic-text.ts";
import { TopicItemsSection } from "./TopicItemsSection.tsx";
import { TopicOverview } from "./TopicOverview.tsx";
import { useTopicPage } from "./use-topic-page.ts";
import type { TopicState } from "./use-topic-page.ts";

function Loading() {
  return <Skeleton label={TOPIC_PAGE.loading} row="rl-row" title="rl-title" />;
}

function Body({
  state,
  loadMore,
  write,
  writeRefused,
}: Readonly<{
  state: Exclude<TopicState, { status: "missing" }>;
  loadMore: () => boolean;
  write: () => void;
  writeRefused: boolean;
}>) {
  switch (state.status) {
    case "loading":
      return <Loading />;
    case "failed":
      return null;
    case "ready":
      return (
        <>
          <TopicOverview
            overview={state.overview}
            itemCount={state.topic.itemCount}
            write={write}
            writeRefused={writeRefused}
          />
          <KnownDisagreements disagreements={state.disagreements} />
          <TopicItemsSection state={state} loadMore={loadMore} />
        </>
      );
    default: {
      const exhaustive: never = state;

      return exhaustive;
    }
  }
}

export function TopicPage({ topicKey, route }: Readonly<{ topicKey: string; route: Route }>) {
  const { state, retry, loadMore, writeOverview, writeRefused } = useTopicPage(topicKey, route);
  const name = state.status === "ready" ? state.topic.name : "";

  const title = <title>{titleOf("topic", name)}</title>;

  if (state.status === "missing") {
    return (
      <>
        {title}
        <MissingPage />
      </>
    );
  }

  return (
    <>
      {title}
      <PageFrame
        title={name}
        ready={state.status !== "loading"}
        topicKey={state.status === "ready" ? state.topic.key : undefined}
      >
        <main className="pg-col rl-col" aria-busy={state.status === "loading"}>
          <RetryNotice
            failed={state.status === "failed"}
            text={TOPIC_PAGE.loadFailed}
            action={retry}
          />
          <Body
            state={state}
            loadMore={loadMore}
            write={writeOverview}
            writeRefused={writeRefused}
          />
        </main>
      </PageFrame>
    </>
  );
}
