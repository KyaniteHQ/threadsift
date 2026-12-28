import { PROPOSAL_KINDS } from "../../src/core/contract/proposal-contract.ts";
import type {
  Proposal,
  ProposalKind,
  ProposalPage,
} from "../../src/core/contract/proposal-contract.ts";
import { LONG_NAME, LONG_WORD } from "./hard-items.ts";

const PLAIN_NAME = "Home servers";
const REASON = `Both sides speak of the same thing, as ${LONG_WORD} shows.`;

function openProposal(kind: ProposalKind, id: number): Proposal {
  const open = { id, state: kind === "tag-merge" ? "applying" : "open" } as const;

  switch (kind) {
    case "tag-merge":
    case "topic-merge":
      return {
        ...open,
        kind,
        reason: REASON,
        failedRuns: 1,
        from: { id: 1, name: LONG_NAME, items: 12 },
        into: { id: 2, name: PLAIN_NAME, items: 3 },
      };
    case "highlight-lost":
      return {
        ...open,
        kind,
        highlight: { id: 1, quote: REASON, item: { id: 1, source: "article", title: LONG_WORD } },
      };
    case "overview-gap":
      return {
        ...open,
        kind,
        topic: { key: "home servers", name: PLAIN_NAME, uncovered: 2, items: 9 },
      };
    case "items-disagree":
      return {
        ...open,
        kind,
        reason: REASON,
        topic: { key: "home servers", name: PLAIN_NAME },
        first: { id: 1, title: LONG_WORD, summary: REASON },
        second: { id: 2, title: PLAIN_NAME, summary: "A short summary." },
      };
    default:
      return kind satisfies never;
  }
}

export const openProposals = (checkedAt: number): ProposalPage => ({
  proposals: PROPOSAL_KINDS.map((kind, index) => openProposal(kind, index + 1)),
  checkedAt,
  provider: true,
  next: null,
});
