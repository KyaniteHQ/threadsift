import { useRef } from "react";

import { Ghosts } from "./Ghosts.tsx";
import { LoadingOverview, LoadingTopicItems } from "./LoadingPages.tsx";
import { MissingPage } from "./MissingPage.tsx";
import { Page, PageHead } from "./PageFrame.tsx";
import type { Route } from "./routing.ts";
import { titleOf } from "./screens.ts";
import { TOPIC_PAGE } from "./topic-text.ts";
import { TopicHead, TopicMain } from "./TopicParts.tsx";
import { PageNotLoaded } from "./Unreachable.tsx";
import { useTopicPage } from "./use-topic-page.ts";

type Read = Readonly<ReturnType<typeof useTopicPage>>;

function Topic({ page }: Readonly<{ page: Read }>) {
  const { state, retry } = page;
  const pane = useRef<HTMLElement>(null);

  if (state.status === "missing") return <MissingPage />;

  if (state.status === "failed") return <PageNotLoaded retry={retry} />;

  const ready = state.status === "ready" ? state : null;

  return (
    <Page column="page">
      <PageHead
        title={ready?.topic.name ?? ""}
        ready={ready !== null}
        topic={ready?.topic.color ?? "none"}
      >
        {ready === null ? (
          <Ghosts label={TOPIC_PAGE.loading}>
            <LoadingOverview />
          </Ghosts>
        ) : (
          <TopicHead ready={ready} page={page} pane={pane} />
        )}
      </PageHead>
      <main
        key={ready === null ? "ghost" : "list"}
        ref={pane}
        className="pg-col"
        aria-busy={ready === null}
      >
        {ready === null ? (
          <LoadingTopicItems />
        ) : (
          <TopicMain ready={ready} loadMore={page.loadMore} />
        )}
      </main>
    </Page>
  );
}

export function TopicPage({ topicKey, route }: Readonly<{ topicKey: string; route: Route }>) {
  const page = useTopicPage(topicKey, route);
  const { state } = page;

  return (
    <>
      <title>{titleOf("topic", state.status === "ready" ? state.topic.name : "")}</title>
      <Topic page={page} />
    </>
  );
}
