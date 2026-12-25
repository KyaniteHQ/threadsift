import type { BotTaskKinds } from "../../features/ai/core/bot-task-kinds.ts";
import { digestKind } from "../../features/digest/core/digest-kind.ts";
import { DIGEST_TASK } from "../../features/digest/core/digest-task.ts";
import { relatedKind } from "../../features/related/core/related-kind.ts";
import { disagreementKind } from "../../features/wiki/core/disagreement-job.ts";
import { proposalsKind, topicProposalsKind } from "../../features/wiki/core/proposal-job.ts";
import { topicOverviewKind } from "../../features/wiki/core/topic-overview-kind.ts";
import { xIntakeKind } from "../../features/x/core/x-intake.ts";

export const BOT_TASK_KINDS = {
  work: {
    digest: digestKind,
    topic_overview: topicOverviewKind,
    related_pick: relatedKind,
    proposals: proposalsKind,
    topic_proposals: topicProposalsKind,
    disagreement_proposals: disagreementKind,
  },
  intake: xIntakeKind,
  sample: DIGEST_TASK,
} as const satisfies BotTaskKinds;
