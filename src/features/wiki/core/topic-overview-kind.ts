import { AI_DEADLINE_MS } from "../../../core/contract/ai-contract.ts";
import type { ClaimedTopicJob } from "../../../core/jobs/job-outcome.ts";
import { defineJob } from "../../../core/jobs/job-spec.ts";
import { defineAiKind } from "../../ai/core/ai-kind.ts";
import { inputsHold } from "./topic-coverage.ts";
import { ContextSchema } from "./topic-overview-context.ts";
import type { OverviewContext } from "./topic-overview-context.ts";
import { preparedOverview } from "./topic-overview-prepare.ts";
import { overviewRefused, overviewGaveUp } from "./topic-overview-run.ts";
import {
  OVERVIEW_OUTPUT_TOKENS,
  TOPIC_OVERVIEW_TASK,
  topicOverviewTask,
} from "./topic-overview-task.ts";
import { revisedStored } from "./topic-overview-write.ts";

function overviewCurrent({ topicId, revision, included, removed, removedTotal }: OverviewContext) {
  return inputsHold(topicId, { revision, included, removed, removedTotal });
}

export const topicOverviewKind = defineAiKind({
  kind: TOPIC_OVERVIEW_TASK,
  context: ContextSchema,
  label: "Overview",
  task: topicOverviewTask,
  current: overviewCurrent,
  holds: overviewCurrent,
  prepare: async (ports, job: ClaimedTopicJob) => {
    const prepared = await preparedOverview(ports.db, job);

    if (prepared.kind === "settled") return prepared;

    const { read, prompt, topicId } = prepared;
    const revision = read.page?.revision ?? 0;

    return {
      kind: "ask",
      context: {
        topicId,
        revision,
        builtFrom: read.page?.builtFrom ?? [],
        included: prompt.included.map(({ id, digest }) => ({ id, digest })),
        removed: read.removed,
        removedTotal: read.removedTotal,
        citable: prompt.citable,
        mustChange: prompt.mustChange,
        current: prompt.current,
      },
      input: prompt.input,
      inputRevision: revision,
      maxOutputTokens: OVERVIEW_OUTPUT_TOKENS,
    };
  },
  refused: (db, { topicId }, reason) => ({ writes: [overviewRefused(db, topicId, reason)] }),
  publish: (db, { context, result }) => revisedStored(db, { context, result }),
});

export const topicOverviewHandler = defineJob("topic_overview", {
  deadlineMs: AI_DEADLINE_MS,
  attempt: topicOverviewKind.attempt,
  exhausted: (db, job) => overviewGaveUp(db, job),
});
