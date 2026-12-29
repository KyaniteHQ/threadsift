import { exportHandler } from "../../features/backup/core/export-job.ts";
import { restoreHandler } from "../../features/backup/core/restore-job.ts";
import { digestHandler } from "../../features/digest/core/digest-job.ts";
import { fetchHandler } from "../../features/fetch/core/fetch-job.ts";
import { relatedPickHandler } from "../../features/related/core/related-kind.ts";
import { topicOverviewHandler } from "../../features/wiki/core/topic-overview-kind.ts";
import { xVerifyHandler } from "../../features/x/core/x-verify-job.ts";
import type { JobKindAbout } from "../contract/job-contract.ts";
import { MINUTE_MS } from "../contract/time-units.ts";
import { defineJob } from "../jobs/job-spec.ts";
import type { Specs } from "../jobs/job-spec.ts";

function endsUnread<Kind extends JobKindAbout<"library">>(kind: Kind) {
  return defineJob(kind, {
    deadlineMs: MINUTE_MS,
    attempt: () => Promise.resolve({ writes: [] }),
  });
}

export const HANDLERS = {
  fetch: fetchHandler,
  x_verify: xVerifyHandler,
  digest: digestHandler,
  topic_overview: topicOverviewHandler,
  related_pick: relatedPickHandler,
  proposals: endsUnread("proposals"),
  topic_proposals: endsUnread("topic_proposals"),
  disagreement_proposals: endsUnread("disagreement_proposals"),
  export: exportHandler,
  restore: restoreHandler,
} satisfies Specs;
