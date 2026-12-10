import { X_VERIFY_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import type { ClaimedJob, JobPorts, SettledOutcome } from "../../../core/kernel/job-outcome.ts";
import { settledThread } from "../../item/core/fetch-content.ts";
import {
  fewerThanStored,
  holdsAtLeastStored,
  ownerOfItem,
  repliesOf,
} from "../../thread/core/thread-store.ts";
import { NOTE_OF_REFUSAL } from "./x-fetcher.ts";
import { verificationOf } from "./x-verify-read.ts";
import type { Verification } from "./x-verify-read.ts";
import { progressOf } from "./x-verify-state.ts";
import type { Progress } from "./x-verify-state.ts";
import { guarded, reopened, afterRefusedRoot, unreadableWrites } from "./x-verify-store.ts";
import type { WithdrawnNote } from "./x-verify-store.ts";
import { publishableThread } from "./x-verify-thread.ts";

type Ending = Exclude<Progress, { kind: "asking" }> | { readonly kind: "gave-up" };

type Ready = Extract<Progress, { kind: "ready" }>;

export function withdrawn(
  ports: JobPorts,
  job: Readonly<ClaimedJob>,
  revision: number,
  note: WithdrawnNote = null,
): SettledOutcome {
  return { writes: unreadableWrites(ports.db, job.itemId, revision, note) };
}

async function rebuilt(ports: JobPorts, job: Readonly<ClaimedJob>): Promise<SettledOutcome> {
  const stored = await verificationOf(ports.db, job.itemId);

  if (stored.kind === "missing") return { writes: [] };

  if (stored.kind === "unreadable") return withdrawn(ports, job, stored.revision);

  const { verification } = stored;
  const progress = progressOf(verification.thread, verification.judged);

  return progress.kind === "asking"
    ? { writes: [], continuation: [reopened(ports.db, job.itemId, job.address)] }
    : ended(ports, job, verification, progress);
}

function reportVerified({
  thread,
  dropped,
  followUps,
  quotes,
  unverifiedTails,
  photoless,
}: Readonly<Ready>): void {
  report("x-verify", {
    replies: thread.replies.length,
    dropped,
    followUps,
    quoted: quotes.length,
    unverifiedTails,
    photoless,
  });
}

async function published(
  ports: JobPorts,
  job: Readonly<ClaimedJob>,
  row: Readonly<Verification>,
  ready: Readonly<Ready>,
): Promise<SettledOutcome> {
  const thread = await publishableThread(ports.db, job.itemId, ready);

  if (thread === null) {
    report("x-fetch-refused", { category: "answer-refused" });

    return withdrawn(ports, job, row.revision, NOTE_OF_REFUSAL["answer-refused"]);
  }

  if (await fewerThanStored(ports.db, ownerOfItem(job.itemId), thread)) {
    report("x-fetch-refused", { category: "fewer-replies" });

    return withdrawn(ports, job, row.revision, NOTE_OF_REFUSAL["fewer-replies"]);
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
    holdsAtLeastStored(job.itemId, repliesOf(thread)),
    () => rebuilt(ports, job),
  );
}

export function ended(
  ports: JobPorts,
  job: Readonly<ClaimedJob>,
  row: Readonly<Verification>,
  ending: Readonly<Ending>,
): Promise<SettledOutcome> {
  switch (ending.kind) {
    case "ready":
      return published(ports, job, row, ending);
    case "refused":
      report("x-verify-refused", { reason: "root" });

      return Promise.resolve({ writes: afterRefusedRoot(ports.db, job, row) });
    case "gave-up":
      report("x-verify-refused", { reason: "unavailable" });

      return Promise.resolve(withdrawn(ports, job, row.revision, "x-unconfirmed"));
    default: {
      const exhaustive: never = ending;

      throw new Error(exhaustive);
    }
  }
}
