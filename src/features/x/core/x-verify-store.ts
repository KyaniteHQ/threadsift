import { eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { XReadNote } from "../../../core/contract/x-read-note.ts";
import type { Judged } from "../../../core/contract/x-verdict.ts";
import type { XThreadValue } from "../../../core/contract/x-wire.ts";
import { closeVerifyJob } from "../../../core/jobs/job-close.ts";
import type { JobWrites, SettledOutcome } from "../../../core/jobs/job-outcome.ts";
import { openingItemJob } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { guardHolds } from "../../../core/kernel/guards.ts";
import { items } from "../../../core/schema/schema.ts";
import {
  verificationAdvanced,
  verificationEnded,
  verificationStarted,
} from "../../../core/x-verifications/x-verification-rows.ts";
import type { VerificationAt } from "../../../core/x-verifications/x-verification-rows.ts";
import { withdrawnFetch } from "../../item/core/fetch-result.ts";
import { startingJudged } from "./x-verify-state.ts";

export function reopened(db: Database, itemId: number, address: string) {
  return openingItemJob(db, {
    kind: "x_verify",
    address,
    now: Date.now(),
    where: eq(items.id, itemId),
  });
}

export interface VerifiedLater {
  readonly address: string;
  readonly thread: Readonly<XThreadValue>;
  readonly digest: string | null;
}

export function queuedVerification(
  db: Database,
  { itemId, address, thread, digest }: Readonly<VerifiedLater & { itemId: number }>,
): readonly [JobWrites[number], ...JobWrites] {
  return [
    verificationStarted(db, itemId, { thread, digest, judged: startingJudged(thread) }),
    closeVerifyJob(db, itemId),
    reopened(db, itemId, address),
  ];
}

export function savedProgress(
  db: Database,
  itemId: number,
  revision: number,
  judged: Judged,
  thread: Readonly<XThreadValue>,
): BatchItem<"sqlite"> {
  return verificationAdvanced(db, { itemId, revision }, { thread, judged });
}

export type WithdrawnNote = XReadNote | null;

export function unreadableWrites(
  db: Database,
  itemId: number,
  revision: number | null,
  xNote: WithdrawnNote,
): JobWrites {
  return [
    ...withdrawnFetch(db, itemId, "unreadable", xNote),
    verificationEnded(db, { itemId, revision }),
  ];
}

export function guarded(
  db: Database,
  address: VerificationAt,
  outcome: Readonly<SettledOutcome>,
  unchanged: Readonly<SQLWrapper>,
  rebuilt: () => Promise<SettledOutcome>,
): SettledOutcome {
  const { precondition } = outcome;

  return {
    ...outcome,
    writes: [...outcome.writes, verificationEnded(db, address)],
    precondition: {
      holds: sql`${unchanged} and ${precondition?.holds ?? sql`1`}`,
      rebuild: async () =>
        precondition !== undefined && (await guardHolds(db, unchanged))
          ? guarded(db, address, await precondition.rebuild(), unchanged, rebuilt)
          : rebuilt(),
    },
  };
}
