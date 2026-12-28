import { itemPath } from "../../../src/core/contract/item-path.ts";
import { citationId, overviewTokens } from "../../../src/core/contract/topic-overview-contract.ts";
import type { Overview } from "../../../src/core/contract/topic-overview-contract.ts";
import { keyed } from "../base/keyed.ts";
import { TOPIC_PAGE, citationLabel } from "../base/topic-text.ts";
import { OwnerOnly, useVisitor } from "../data/database-context.ts";
import { AlertRegion } from "../frame/RetryRegions.tsx";
import { InternalLink } from "../kit/InternalLink.tsx";
import { PlaceLink } from "../kit/PlaceLink.tsx";
import { useHidden } from "../store/use-hidden.ts";
import { shownOverview } from "./overview-citations.ts";

type Cited = Overview["cited"][number];

function Citation({ source }: Readonly<{ source: Cited }>) {
  return (
    <InternalLink
      className="tp-cite"
      to={itemPath(source.id)}
      aria-label={citationLabel(source.title)}
    >
      <bdi dir="auto">{source.title}</bdi>
    </InternalLink>
  );
}

function Line({
  line,
  cited,
}: Readonly<{
  line: string;
  cited: Overview["cited"];
}>) {
  const hidden = useHidden();

  return (
    <p className="tp-line" dir="auto">
      {keyed(overviewTokens(line)).map(({ key, text }) => {
        const id = citationId(text);

        if (id === null) return text;

        const source = cited.find((candidate) => candidate.id === id);

        return source === undefined || hidden.has(id) ? null : (
          <Citation key={key} source={source} />
        );
      })}
    </p>
  );
}

function Lines({ overview, cited }: Readonly<{ overview: string; cited: Overview["cited"] }>) {
  return keyed(shownOverview(overview)).map(({ key, text }) => (
    <Line key={key} line={text} cited={cited} />
  ));
}

function Status({
  overview,
  write,
  writeRefused,
}: Readonly<{ overview: Overview; write: () => void; writeRefused: boolean }>) {
  const failed = overview.state === "failed";
  const refusal = writeRefused ? TOPIC_PAGE.overviewRestoring : null;

  return (
    <>
      <output className="rd-note">
        {overview.state === "pending" ? TOPIC_PAGE.overviewPending : null}
      </output>
      {overview.state === "pending" || failed ? null : (
        <Unwritten overview={overview} write={write} />
      )}
      <AlertRegion
        className="tp-status"
        text={refusal ?? (failed ? TOPIC_PAGE.overviewFailed : null)}
        retry={failed ? write : null}
      />
    </>
  );
}

function Unwritten({ overview, write }: Readonly<{ overview: Overview; write: () => void }>) {
  if (overview.text !== null) return null;

  if (!overview.provider) {
    return (
      <div className="tp-status">
        <p className="rd-note">{TOPIC_PAGE.noProvider}</p>
        <PlaceLink to="ai-settings" />
      </div>
    );
  }

  return (
    <div className="tp-status">
      <p className="rd-note">{TOPIC_PAGE.overviewNone}</p>
      <button type="button" className="btn" onClick={write}>
        {TOPIC_PAGE.writeOverview}
      </button>
    </div>
  );
}

export function TopicOverview({
  overview,
  write,
  writeRefused,
}: Readonly<{
  overview: Overview;
  write: () => void;
  writeRefused: boolean;
}>) {
  const visitor = useVisitor();
  if (visitor && overview.text === null) return null;
  return (
    <section className="tp-overview" aria-label={TOPIC_PAGE.overviewHeading}>
      {overview.text === null ? null : (
        <div className="tp-lines">
          <Lines overview={overview.text} cited={overview.cited} />
        </div>
      )}
      <OwnerOnly>
        <Status overview={overview} write={write} writeRefused={writeRefused} />
      </OwnerOnly>
    </section>
  );
}
