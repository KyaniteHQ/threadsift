import type { ProposalKind } from "../../../core/contract/proposal-contract.ts";
import type { BackupTable } from "./backup-table-types.ts";
import {
  DECLINED_PAIR_RULE,
  DISAGREEMENT_PIN_RULE,
  MERGE_PIN_RULE,
  PROPOSAL_RULE,
  pairRule,
  subjectRule,
} from "./restore-rules.ts";

function subjectOfProposal(kind: ProposalKind, ...columns: ReadonlyArray<string>): BackupTable {
  return {
    scope: "whole-table",
    columns: ["proposal_id", "kind", ...columns],
    leftOut: [],
    rule: subjectRule(kind),
  };
}

function pairOfProposal(
  kind: ProposalKind,
  from: string,
  into: string,
  ...digests: ReadonlyArray<string>
): BackupTable {
  return { ...subjectOfProposal(kind, from, into, ...digests), rule: pairRule(kind, from, into) };
}

const DECLINED_PAIRS: BackupTable = {
  scope: "whole-table",
  columns: ["low_id", "high_id"],
  leftOut: [],
  rule: DECLINED_PAIR_RULE,
};

export const PROPOSAL_TABLES = {
  proposals: {
    scope: "whole-table",
    columns: ["id", "kind", "reason", "state", "created_at"],
    leftOut: [],
    mustBeEmpty: true,
    rule: PROPOSAL_RULE,
  },
  tag_merge_proposals: pairOfProposal("tag-merge", "from_tag_id", "into_tag_id"),
  topic_merge_proposals: pairOfProposal("topic-merge", "from_topic_id", "into_topic_id"),
  highlight_lost_proposals: subjectOfProposal("highlight-lost", "highlight_id"),
  overview_gap_proposals: subjectOfProposal("overview-gap", "topic_id"),
  items_disagree_proposals: pairOfProposal(
    "items-disagree",
    "from_item_id",
    "into_item_id",
    "from_digest",
    "into_digest",
  ),
  declined_tag_pairs: DECLINED_PAIRS,
  declined_topic_pairs: DECLINED_PAIRS,
  pins: {
    scope: "whole-table",
    columns: ["id", "kind", "from_key", "from_name", "into_tag_id", "into_topic_id", "created_at"],
    leftOut: [],
    mustBeEmpty: true,
    rule: MERGE_PIN_RULE,
  },
  disagreement_pins: {
    scope: "whole-table",
    columns: [
      "id",
      "low_item_id",
      "high_item_id",
      "low_digest",
      "high_digest",
      "reason",
      "created_at",
    ],
    leftOut: [],
    mustBeEmpty: true,
    rule: DISAGREEMENT_PIN_RULE,
  },
} as const satisfies Readonly<Record<string, BackupTable>>;
