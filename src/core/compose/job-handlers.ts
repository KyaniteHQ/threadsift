import { exportHandler } from "../../features/backup/core/export-job.ts";
import { restoreHandler } from "../../features/backup/core/restore-job.ts";
import { digestHandler } from "../../features/digest/core/digest-job.ts";
import { fetchHandler } from "../../features/fetch/core/fetch-job.ts";
import { relatedPickHandler } from "../../features/related/core/related-kind.ts";
import { disagreementProposalsHandler } from "../../features/wiki/core/disagreement-job.ts";
import { proposalsHandler, topicProposalsHandler } from "../../features/wiki/core/proposal-job.ts";
import { topicOverviewHandler } from "../../features/wiki/core/topic-overview-kind.ts";
import { xVerifyHandler } from "../../features/x/core/x-verify-job.ts";
import type { Specs } from "../jobs/job-spec.ts";

export const HANDLERS = {
  fetch: fetchHandler,
  x_verify: xVerifyHandler,
  digest: digestHandler,
  topic_overview: topicOverviewHandler,
  related_pick: relatedPickHandler,
  proposals: proposalsHandler,
  topic_proposals: topicProposalsHandler,
  disagreement_proposals: disagreementProposalsHandler,
  export: exportHandler,
  restore: restoreHandler,
} satisfies Specs;
