import { Ghosts } from "./Ghosts.tsx";
import { KnownDisagreements } from "./KnownDisagreements.tsx";
import { MissingPage } from "./MissingPage.tsx";
import { Page, PageHead } from "./PageFrame.tsx";
import type { Route } from "./routing.ts";
import { titleOf } from "./screens.ts";
import { TOPIC_PAGE } from "./topic-text.ts";
import { TopicItemsSection } from "./TopicItemsSection.tsx";
import { TopicOverview } from "./TopicOverview.tsx";
import { PageNotLoaded } from "./Unreachable.tsx";
import { useTopicPage } from "./use-topic-page.ts";

type Read = Readonly<ReturnType<typeof useTopicPage>>;

function Topic({ page, topicKey }: Readonly<{ page: Read; topicKey: string }>) {
  const { state, retry, loadMore, writeOverview, writeRefused } = page;

  if (state.status === "missing") return <MissingPage />;

  if (state.status === "failed") return <PageNotLoaded retry={retry} />;

  const ready = state.status === "ready" ? state : null;

  return (
    <Page column="page">
      <PageHead
        title={ready?.topic.name ?? ""}
        ready={ready !== null}
        topicKey={ready?.topic.key ?? topicKey}
      >
        {ready === null ? (
          <Ghosts label={TOPIC_PAGE.loading} />
        ) : (
          <TopicOverview
            overview={ready.overview}
            write={writeOverview}
            writeRefused={writeRefused}
          />
        )}
      </PageHead>
      <main className="pg-col" aria-busy={ready === null}>
        {ready === null ? null : (
          <>
            <KnownDisagreements disagreements={ready.disagreements} />
            <TopicItemsSection state={ready} loadMore={loadMore} />
          </>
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
      <Topic page={page} topicKey={topicKey} />
    </>
  );
}
