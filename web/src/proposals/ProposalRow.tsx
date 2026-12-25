import { memo } from "react";

import type { MergeProposal, Proposal } from "../../../src/core/contract/proposal-contract.ts";
import { PROPOSAL_WORDS, mergeEffect } from "../base/proposals-text.ts";
import { OwnerOnly } from "../data/database-context.ts";
import { ItemsDisagreeBody } from "./ItemsDisagreeBody.tsx";
import { LostHighlightBody } from "./LostHighlightBody.tsx";
import { OverviewGapBody } from "./OverviewGapBody.tsx";
import { rowId } from "./proposal-dom.ts";
import { Actions } from "./ProposalActions.tsx";
import type { RowControls } from "./ProposalActions.tsx";

const SLOT = /\{(from|into)\}/u;

function Effect({ proposal }: Readonly<{ proposal: MergeProposal }>) {
  const { kind, from, into } = proposal;

  return mergeEffect(kind)
    .split(SLOT)
    .map((part) => {
      if (part === "from" || part === "into") {
        return (
          <bdi key={part} dir="auto" className="pr-name">
            {part === "from" ? from.name : into.name}
          </bdi>
        );
      }

      return part;
    });
}

function MergeBody({ proposal }: Readonly<{ proposal: MergeProposal }>) {
  return (
    <>
      <h2 className="pr-effect" tabIndex={-1}>
        <Effect proposal={proposal} />
      </h2>
      <p className="pr-reason" dir="auto">
        <span className="vh">{PROPOSAL_WORDS.reasonLabel}: </span>
        {proposal.reason}
      </p>
    </>
  );
}

function ProposalBody({ proposal }: Readonly<{ proposal: Proposal }>) {
  switch (proposal.kind) {
    case "tag-merge":
    case "topic-merge":
      return <MergeBody proposal={proposal} />;
    case "highlight-lost":
      return <LostHighlightBody proposal={proposal} />;
    case "overview-gap":
      return <OverviewGapBody proposal={proposal} />;
    case "items-disagree":
      return <ItemsDisagreeBody proposal={proposal} />;
    default:
      return proposal satisfies never;
  }
}

export const ProposalRow = memo(function ProposalRow(controls: Readonly<RowControls>) {
  const { proposal } = controls;

  return (
    <li className="pr-row" id={rowId(proposal.id)}>
      <ProposalBody proposal={proposal} />
      <OwnerOnly>
        <Actions {...controls} />
      </OwnerOnly>
    </li>
  );
});
