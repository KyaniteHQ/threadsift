import type { OverviewGapProposal } from "../../../src/core/contract/proposal-contract.ts";
import { OVERVIEW_GAP_EFFECT, overviewCounts } from "../base/proposals-text.ts";
import { TopicEffect } from "./TopicEffect.tsx";

export function OverviewGapBody({
  proposal: { topic },
}: Readonly<{ proposal: OverviewGapProposal }>) {
  return (
    <>
      <TopicEffect effect={OVERVIEW_GAP_EFFECT} topic={topic} />
      <p className="pr-reason">{overviewCounts(topic)}</p>
    </>
  );
}
