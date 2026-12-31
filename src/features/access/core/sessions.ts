import { and, eq, lt, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { digestOf, randomSecret } from "../../../core/contract/encoding.ts";
import { ACCESS_SHOWN_MS } from "../../../core/contract/notice-contract.ts";
import type { SyncCrypto } from "../../../core/contract/sync-crypto.ts";
import { DAY_MS } from "../../../core/contract/time-units.ts";
import { endedRuns, notedRun, runsNamed } from "../../../core/jobs/scheduled-run.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { evenIfOvertaken, guardHolds } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { scheduledRuns, sessions } from "../../../core/schema/schema.ts";

const SESSION_BYTES = 32;
const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * DAY_MS;
const SESSION_MAX_AGE_SECONDS = SESSION_MS / 1000;
const SIGN_IN_PREFIX = "sign-in:";

export const SIGNED_IN = "signed-in/";

export interface StartedSession {
  readonly id: string;
  readonly maxAge: number;
}

type PreparedSession = StartedSession & Readonly<typeof sessions.$inferSelect>;

export function prepareSession(crypto: SyncCrypto): PreparedSession {
  const id = randomSecret(SESSION_BYTES);

  return {
    id,
    maxAge: SESSION_MAX_AGE_SECONDS,
    digest: digestOf(crypto, id),
    expiresAt: Date.now() + SESSION_MS,
  };
}

function insertSession(db: Database, session: Readonly<PreparedSession>) {
  return db.insert(sessions).values({ digest: session.digest, expiresAt: session.expiresAt });
}

function signInNoted(db: Database, { digest }: Readonly<PreparedSession>) {
  return evenIfOvertaken(notedRun(db, `${SIGNED_IN}${digest}`, Date.now()));
}

export function sessionWrites(db: Database, session: Readonly<PreparedSession>) {
  return [
    db.delete(sessions).where(lt(sessions.expiresAt, Date.now())),
    insertSession(db, session),
    signInNoted(db, session),
    evenIfOvertaken(
      endedRuns(
        db,
        sql`${and(runsNamed(SIGNED_IN), lt(scheduledRuns.lastRunAt, Date.now() - ACCESS_SHOWN_MS))}`,
      ),
    ),
  ] as const;
}

export function replaceSessionWrites(db: Database, session: Readonly<PreparedSession>) {
  return [
    endAllSessions(db),
    evenIfOvertaken(endedRuns(db, runsNamed(SIGNED_IN))),
    insertSession(db, session),
    signInNoted(db, session),
  ] as const;
}

export function signInOf(crypto: SyncCrypto, id: string): string {
  return digestOf(crypto, `${SIGN_IN_PREFIX}${id}`);
}

export function sessionIsLive(
  crypto: SyncCrypto,
  id: string,
  now: number | Readonly<SQLWrapper> = Date.now(),
) {
  return sessionDigestIsLive(digestOf(crypto, id), now);
}

export function sessionDigestIsLive(
  digest: string,
  now: number | Readonly<SQLWrapper> = Date.now(),
) {
  return sql`exists (select 1 from ${sessions} where ${sessions.digest} = ${digest} and ${sessions.expiresAt} > ${now})`;
}

export function endAllSessions(db: Database) {
  return db.delete(sessions);
}

export function checkSession({ crypto, db }: Ports, id: string): Promise<boolean> {
  return guardHolds(db, sessionIsLive(crypto, id));
}

export async function endSession(ports: Ports, id: string): Promise<void> {
  await evenIfOvertaken(
    ports.db.delete(sessions).where(eq(sessions.digest, digestOf(ports.crypto, id))),
  );
}
