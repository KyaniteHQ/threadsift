import { itemPath } from "../../../src/core/contract/item-path.ts";
import type { TopicPage } from "../../../src/core/contract/topic-overview-contract.ts";
import { TOPIC_PAGE } from "../base/topic-text.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { useShownRows } from "../store/use-hidden.ts";

type Disagreement = TopicPage["disagreements"][number];

type Side = Disagreement["items"][number];

function SideLink({ side }: Readonly<{ side: Side }>) {
  return (
    <li>
      <InternalLink className="pr-side" to={itemPath(side.id)}>
        <bdi dir="auto">{side.title}</bdi>
      </InternalLink>
    </li>
  );
}

function Entry({ disagreement }: Readonly<{ disagreement: Disagreement }>) {
  return (
    <li>
      <p dir="auto">{disagreement.reason}</p>
      <ul role="list" className="pr-sides" aria-label={TOPIC_PAGE.disagreementsEntryLabel}>
        {disagreement.items.map((side) => (
          <SideLink key={side.id} side={side} />
        ))}
      </ul>
    </li>
  );
}

const itemsOf = ({ items }: Readonly<Disagreement>) => items.map(({ id }) => id);

export function KnownDisagreements({
  disagreements: found,
}: Readonly<{ disagreements: TopicPage["disagreements"] }>) {
  const disagreements = useShownRows(found, itemsOf);

  if (disagreements.length === 0) return null;

  return (
    <section className="tp-disagreements">
      <h2>{TOPIC_PAGE.disagreementsHeading}</h2>
      <ul role="list" className="tp-dis-list">
        {disagreements.map((disagreement) => (
          <Entry key={disagreement.id} disagreement={disagreement} />
        ))}
      </ul>
    </section>
  );
}
