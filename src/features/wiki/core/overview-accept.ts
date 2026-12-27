import { eq, sql } from "drizzle-orm";

import type { Acceptance } from "../../../core/contract/proposal-contract.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { libraryChanged, showsLibrary } from "../../../core/library-hold/library-identity.ts";
import type { ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { overviewGapProposals, proposals } from "../../../core/schema/schema.ts";
import { startOverview } from "./overview-start.ts";
import { proposalAccepted } from "./proposal-lifecycle.ts";
import { hasUncovered, overviewGap } from "./topic-coverage.ts";

type OverviewGapAcceptance = Extract<
  Acceptance,
  "done" | "unknown" | "not-open" | "no-provider" | "not-current" | "restoring"
>;

function stillOpen(id: number, topicId: number) {
  return sql`exists (select 1 from ${proposals} join ${overviewGapProposals} on ${overviewGapProposals.proposalId} = ${proposals.id} where ${proposals.id} = ${id} and ${proposals.state} = 'open' and ${overviewGapProposals.topicId} = ${topicId}) and ${hasUncovered(topicId)}`;
}

export async function acceptOverviewGap(
  ports: JobPorts,
  id: number,
  shown: ShownLibrary,
): Promise<OverviewGapAcceptance> {
  const { db } = ports;

  if (await libraryChanged(db, shown)) return "not-current";

  const [row] = await db
    .select({ state: proposals.state, topicId: overviewGapProposals.topicId })
    .from(proposals)
    .innerJoin(overviewGapProposals, eq(overviewGapProposals.proposalId, proposals.id))
    .where(eq(proposals.id, id));

  if (row === undefined) return "unknown";

  if (row.state !== "open") return "not-open";

  const started = await startOverview(ports, row.topicId, {
    when: sql`${showsLibrary(shown)} and ${stillOpen(id, row.topicId)}`,
    after: (opened) => proposalAccepted(db, "overview-gap", id, opened),
  });

  if (started.kind === "started") return "done";

  if (started.kind === "restoring") return started.kind;

  const [now] = await db
    .select({
      state: proposals.state,
      current: sql<number>`${overviewGap(overviewGapProposals.topicId)}`,
    })
    .from(proposals)
    .innerJoin(overviewGapProposals, eq(overviewGapProposals.proposalId, proposals.id))
    .where(eq(proposals.id, id));

  if (now === undefined) return "unknown";

  if (now.state !== "open") return "not-open";

  if (started.kind === "no-provider") return "no-provider";

  return started.kind === "stale" && now.current === 1
    ? acceptOverviewGap(ports, id, shown)
    : "not-current";
}
