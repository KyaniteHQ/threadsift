import { AI_DEADLINE_MS, AI_LIST_OUTPUT_TOKENS } from "../../../core/contract/ai-contract.ts";
import { WEEKLY_TASK } from "../../../core/contract/proposal-contract.ts";
import type { MergeKind } from "../../../core/contract/proposal-contract.ts";
import { defineJob } from "../../../core/jobs/job-spec.ts";
import { readCatalogVersion } from "./catalog.ts";
import { MERGE } from "./merge-kinds.ts";
import { readProposalNames } from "./proposal-input.ts";
import { SentNamesSchema } from "./proposal-sent.ts";
import type { Sent } from "./proposal-sent.ts";
import { namesStill, storedMerges } from "./proposal-stored.ts";
import { proposalsTask } from "./proposal-task.ts";
import type { ProposalsResult } from "./proposal-task.ts";
import { weeklyKind } from "./weekly-kind.ts";
import type { WeeklyRun } from "./weekly-kind.ts";

function runOf(kind: MergeKind): WeeklyRun<Sent, ProposalsResult> {
  return {
    kind: WEEKLY_TASK[kind],
    label: MERGE[kind].label,
    event: MERGE[kind].event,
    sent: SentNamesSchema,
    maxOutputTokens: AI_LIST_OUTPUT_TOKENS,
    read: async (db, job) => {
      const inputRevision = await readCatalogVersion(db);
      const read = await readProposalNames(db, kind, job);

      return read === null ? null : { ...read, inputRevision };
    },
    task: (sent) => proposalsTask(kind, sent),
    holds: (sent) => namesStill(kind, sent),
    stored: (db, { sent, result }) => storedMerges(db, kind, sent, result.merges),
    recorded: ({ sent, result }) => ({ ...result, newestId: sent.newestId }),
  };
}

export const proposalsKind = weeklyKind(runOf("tag-merge"));

export const topicProposalsKind = weeklyKind(runOf("topic-merge"));

export const proposalsHandler = defineJob("proposals", {
  deadlineMs: AI_DEADLINE_MS,
  attempt: proposalsKind.attempt,
});

export const topicProposalsHandler = defineJob("topic_proposals", {
  deadlineMs: AI_DEADLINE_MS,
  attempt: topicProposalsKind.attempt,
});
