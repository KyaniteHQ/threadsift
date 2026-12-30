import { exportHandler } from "../../features/backup/core/export-job.ts";
import { restoreHandler } from "../../features/backup/core/restore-job.ts";
import { digestHandler } from "../../features/digest/core/digest-job.ts";
import { fetchHandler } from "../../features/fetch/core/fetch-job.ts";
import { relatedPickHandler } from "../../features/related/core/related-kind.ts";
import { xVerifyHandler } from "../../features/x/core/x-verify-job.ts";
import type { Specs } from "../jobs/job-spec.ts";

export const HANDLERS = {
  fetch: fetchHandler,
  x_verify: xVerifyHandler,
  digest: digestHandler,
  related_pick: relatedPickHandler,
  export: exportHandler,
  restore: restoreHandler,
} satisfies Specs;
