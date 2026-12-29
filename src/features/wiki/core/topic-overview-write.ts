import { eq, sql } from "drizzle-orm";

import { overviewText } from "../../../core/contract/topic-overview-contract.ts";
import type { SettledOutcome } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { topicPages } from "../../../core/schema/schema.ts";
import type { Stored } from "../../ai/core/guarded-outcome.ts";
import { guardedOutcome } from "../../ai/core/guarded-outcome.ts";
import { inputsHold, removedItemIds, uncoveredCount } from "./topic-coverage.ts";
import type { OverviewContext } from "./topic-overview-context.ts";
import type { OverviewBasis, OverviewRead, OverviewSent } from "./topic-overview-input.ts";
import { continuingOverview } from "./topic-overview-run.ts";
import type { OverviewResult } from "./topic-overview-task.ts";
import { storedPage } from "./topic-page-store.ts";

export function idleOutcome(db: Database, topicId: number): SettledOutcome {
  const noGaps = sql`${uncoveredCount(topicId)} = 0 and not exists (${removedItemIds(topicId)})`;

  return guardedOutcome(db, noGaps);
}

function currentInputs(
  topicId: number,
  read: Readonly<OverviewBasis>,
  included: OverviewSent["included"],
) {
  return inputsHold(topicId, {
    revision: read.page?.revision ?? 0,
    included,
    removed: read.removed,
    removedTotal: read.removedTotal,
  });
}

export function keptOutcome(
  db: Database,
  topicId: number,
  { read, prompt }: Readonly<{ read: Readonly<OverviewRead>; prompt: Readonly<OverviewSent> }>,
): SettledOutcome {
  return {
    ...guardedOutcome(db, currentInputs(topicId, read, prompt.included), {
      writes: storedPage(db, {
        topicId,
        read,
        prompt,
        overview: prompt.current,
        previous: read.page?.overview ?? null,
      }),
    }),
    continuation: [continuingOverview(db, topicId, sql`1`)],
  };
}

export async function revisedStored(
  db: Database,
  { context, result }: Readonly<{ context: OverviewContext; result: Readonly<OverviewResult> }>,
): Promise<Stored> {
  const overview = result.unchanged ? context.current : overviewText(result);

  const [page] = await db
    .select({ overview: topicPages.overview })
    .from(topicPages)
    .where(eq(topicPages.topicId, context.topicId));

  const writes = storedPage(db, {
    topicId: context.topicId,
    read: {
      page: { revision: context.revision, builtFrom: context.builtFrom },
      removed: context.removed,
      removedTotal: context.removedTotal,
    },
    prompt: { current: context.current, included: context.included },
    overview,
    previous: page?.overview ?? null,
  });

  return { writes, continuation: [continuingOverview(db, context.topicId, sql`1`)] };
}
