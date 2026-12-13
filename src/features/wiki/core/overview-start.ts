import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { refusedByGuard } from "../../../core/kernel/guards.ts";
import type { JobPorts } from "../../../core/kernel/job-outcome.ts";
import { enqueueRows } from "../../../core/kernel/job-rows.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import { heldBatch, whileOpen } from "../../../core/kernel/restore-hold.ts";
import type { Closed } from "../../../core/kernel/restore-hold.ts";
import { digests, items } from "../../../core/kernel/schema.ts";
import { hasOpenOverview, openOverviewJob } from "./topic-coverage.ts";
import { openingOverview } from "./topic-departure.ts";
import { overviewOpened } from "./topic-overview-run.ts";

type OverviewStart =
  | { readonly kind: "started" | "no-provider" | "no-items" | "stale" | "library-changed" }
  | { readonly kind: "open"; readonly jobId: number }
  | Closed;

function newestOwner(topicId: number): SQL {
  return sql`(select owner.id from ${items} as owner join ${digests} as kept on kept.item_id = owner.id where owner.topic_id = ${topicId} order by owner.saved_at desc, owner.id desc limit 1)`;
}

function overviewStartable(topicId: number): SQL {
  return sql`${providerSet()} and ${newestOwner(topicId)} is not null and not ${hasOpenOverview(topicId)}`;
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
      owner: sql<number | null>`${newestOwner(topicId)}`,
      openJob: sql<number | null>`${openOverviewJob(topicId)}`,
    })
    .from(sql`(select 1)`);

  if (facts?.library !== 1) return { kind: "library-changed" };

  if (facts.provider !== 1) return { kind: "no-provider" };

  if (facts.owner === null) return { kind: "no-items" };

  return facts.openJob === null ? { kind: "stale" } : { kind: "open", jobId: facts.openJob };
}

export async function startOverview(
  ports: JobPorts,
  topicId: number,
  {
    library = sql`1`,
    when = sql`1`,
    after = [],
  }: Readonly<{
    library?: Readonly<SQLWrapper>;
    when?: Readonly<SQLWrapper>;
    after?: ReadonlyArray<BatchItem<"sqlite">>;
  }> = {},
): Promise<OverviewStart> {
  const { db } = ports;

  try {
    return await whileOpen(async (): Promise<OverviewStart> => {
      const written = await heldBatch(
        db,
        [openingOverview(db, newestOwner(topicId)), ...after, overviewOpened(db, topicId)] as const,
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
