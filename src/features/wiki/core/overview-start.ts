import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { enqueueRows } from "../../../core/jobs/job-rows.ts";
import { refusedByGuard } from "../../../core/kernel/guards.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import { heldBatch, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { digestedCount, hasOpenOverview, openOverviewJob } from "./topic-coverage.ts";
import { openingOverview } from "./topic-departure.ts";
import { overviewOpened } from "./topic-overview-lifecycle.ts";

type OverviewStart =
  | { readonly kind: "started" | "no-provider" | "no-items" | "stale" | "library-changed" }
  | { readonly kind: "open"; readonly jobId: number }
  | Closed;

function overviewStartable(topicId: number): SQL {
  return sql`${providerSet()} and ${digestedCount(topicId)} > 0 and not ${hasOpenOverview(topicId)}`;
}

async function refusalOf(
  ports: JobPorts,
  topicId: number,
  library: Readonly<SQLWrapper>,
): Promise<OverviewStart> {
  const [facts] = await ports.db
    .select({
      library: sql<number>`${library}`,
      provider: sql<number>`${providerSet()}`,
      digested: sql<number>`${digestedCount(topicId)}`,
      openJob: sql<number | null>`${openOverviewJob(topicId)}`,
    })
    .from(sql`(select 1)`);

  if (facts?.library !== 1) return { kind: "library-changed" };

  if (facts.provider !== 1) return { kind: "no-provider" };

  if (facts.digested === 0) return { kind: "no-items" };

  return facts.openJob === null ? { kind: "stale" } : { kind: "open", jobId: facts.openJob };
}

export async function startOverview(
  ports: JobPorts,
  topicId: number,
  {
    library = sql`1`,
    when = sql`1`,
    after = () => [],
  }: Readonly<{
    library?: Readonly<SQLWrapper>;
    when?: Readonly<SQLWrapper>;
    after?: (opened: SQL) => ReadonlyArray<BatchItem<"sqlite">>;
  }> = {},
): Promise<OverviewStart> {
  const { db } = ports;

  try {
    return await whileOpen(async (): Promise<OverviewStart> => {
      const written = await heldBatch(
        db,
        [
          openingOverview(db, topicId),
          ...after(sql`changes() > 0`),
          overviewOpened(db, topicId),
        ] as const,
        sql`${library} and ${overviewStartable(topicId)} and ${when}`,
      );

      if (written === null) return refusalOf(ports, topicId, library);

      const [queued] = written;

      await enqueueRows(ports, queued);

      return { kind: "started" };
    });
  } catch (error) {
    if (refusedByGuard(error)) return { kind: "stale" };

    throw error;
  }
}
