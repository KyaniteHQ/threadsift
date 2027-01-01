import { sql } from "drizzle-orm";

import { X_VERIFY_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import type { ClaimedIntakeJob, JobPorts, SettledOutcome } from "../../../core/jobs/job-outcome.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { highlightsAre } from "../../../core/x-verifications/highlighted-comments.ts";
import { verificationOf } from "../../../core/x-verifications/x-verification-read.ts";
import type { Verification } from "../../../core/x-verifications/x-verification-read.ts";
import { settledThread } from "../../item/core/fetch-content.ts";
import {
  fewerXRepliesThanStored,
  holdsAtLeastStoredXReplies,
} from "../../item/core/stored-x-replies.ts";
import type { StoredThread } from "../../source/core/stored-thread.ts";
import { progressOf } from "./x-verify-state.ts";
import type { Progress } from "./x-verify-state.ts";
import { guarded, reopened, unreadableWrites } from "./x-verify-store.ts";
import type { WithdrawnNote } from "./x-verify-store.ts";
import { publishableThread } from "./x-verify-thread.ts";

type Ending = Exclude<Progress, { kind: "asking" }> | { readonly kind: "gave-up" };

type Ready = Extract<Progress, { kind: "ready" }>;

export function withdrawn(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  revision: number,
  note: WithdrawnNote = null,
): SettledOutcome {
  return { writes: unreadableWrites(ports.db, job.itemId, revision, note) };
}

async function rebuilt(ports: JobPorts, job: Readonly<ClaimedIntakeJob>): Promise<SettledOutcome> {
  const stored = await verificationOf(ports.db, job.itemId);

  if (stored.kind === "missing") return { writes: [] };

  if (stored.kind === "unreadable") return withdrawn(ports, job, stored.revision);

  const { verification } = stored;
  const progress = progressOf(verification.thread, verification.judged);

  return progress.kind === "asking"
    ? { writes: [], continuation: [reopened(ports.db, job.itemId, job.address)] }
    : ended(ports, job, verification, progress);
}

function losesLateHighlight(
  { highlighted = [], chosenWith = [] }: Verification["thread"],
  { nodes }: Readonly<Pick<StoredThread, "nodes">>,
): boolean {
  const shown = new Set([...chosenWith, ...nodes.map(({ id }) => id)]);

  return highlighted.some((id) => !shown.has(id));
}

function reportVerified({
  thread,
  dropped,
  posts,
  quotes,
  unverifiedTails,
  photoless,
}: Readonly<Ready>): void {
  report("x-verify", {
    replies: thread.replies.length,
    dropped,
    followUps: posts.filter(({ role }) => role === "follow-up").length,
    quoted: quotes.length,
    unverifiedTails,
    photoless,
  });
}

async function published(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  row: Readonly<Verification>,
  ready: Readonly<Ready>,
): Promise<SettledOutcome> {
  const thread = await publishableThread(ports.db, job.itemId, ready);

  if (thread === null) {
    report("x-fetch-refused", { category: "answer-refused" });

    return withdrawn(ports, job, row.revision, "x-answer-refused");
  }

  const sameHighlights = highlightsAre(job.itemId, row.thread.highlighted ?? []);
  const isFewer = await fewerXRepliesThanStored(ports.db, job.itemId, thread);

  if (isFewer || losesLateHighlight(row.thread, thread)) {
    report("x-fetch-refused", { category: "fewer-replies" });

    const refusal = withdrawn(ports, job, row.revision, "x-fewer-replies");

    return isFewer
      ? refusal
      : {
          ...refusal,
          precondition: { holds: sameHighlights, rebuild: () => rebuilt(ports, job) },
        };
  }

  reportVerified(ready);

  const outcome = await settledThread(
    ports,
    job,
    thread,
    AbortSignal.timeout(X_VERIFY_DEADLINE_MS),
    row.digest,
  );

  return guarded(
    ports.db,
    { itemId: job.itemId, revision: row.revision },
    outcome,
    sql`${holdsAtLeastStoredXReplies(job.itemId, thread)} and ${sameHighlights}`,
    () => rebuilt(ports, job),
  );
}

export function ended(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  row: Readonly<Verification>,
  ending: Readonly<Ending>,
): Promise<SettledOutcome> {
  switch (ending.kind) {
    case "ready":
      return published(ports, job, row, ending);
    case "refused":
      report("x-verify-refused", { reason: "root" });

      return Promise.resolve(withdrawn(ports, job, row.revision, "x-unconfirmed"));
    case "gave-up":
      report("x-verify-refused", { reason: "unavailable" });

      return Promise.resolve(withdrawn(ports, job, row.revision, "x-unconfirmed"));
    default: {
      const exhaustive: never = ending;

      throw new Error(exhaustive);
    }
  }
}
