import { itemPath } from "../../../src/core/contract/item-path.ts";
import type { ItemsDisagreeProposal } from "../../../src/core/contract/proposal-contract.ts";
import { ITEMS_DISAGREE_EFFECT, PROPOSAL_WORDS, sideNamedWords } from "../base/proposals-text.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { reasonId, sidesId } from "./proposal-dom.ts";
import { TopicEffect } from "./TopicEffect.tsx";

type Side = ItemsDisagreeProposal["first"];

function SideOf({ side, other }: Readonly<{ side: Side; other: Side }>) {
  return (
    <li>
      <InternalLink className="pr-side" to={itemPath(side.id)}>
        <bdi dir="auto">{side.title}</bdi>
        <span className="vh">, {sideNamedWords(other.title)}</span>
      </InternalLink>
      <p className="pr-side-sum" dir="auto">
        <span className="vh">{PROPOSAL_WORDS.summaryLabel}: </span>
        {side.summary}
      </p>
    </li>
  );
}

export function ItemsDisagreeBody({ proposal }: Readonly<{ proposal: ItemsDisagreeProposal }>) {
  const { topic, first, second, reason } = proposal;

  return (
    <>
      <TopicEffect effect={ITEMS_DISAGREE_EFFECT} topic={topic} />
      <ul role="list" className="pr-sides" id={sidesId(proposal.id)}>
        <SideOf side={first} other={second} />
        <SideOf side={second} other={first} />
      </ul>
      <p className="pr-reason" dir="auto" id={reasonId(proposal.id)}>
        <span className="vh">{PROPOSAL_WORDS.reasonLabel}: </span>
        {reason}
      </p>
    </>
  );
}
