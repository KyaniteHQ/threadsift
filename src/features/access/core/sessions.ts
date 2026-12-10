import { eq, lt, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { Crypto } from "../../../core/contract/crypto.ts";
import { digestOf, randomSecret } from "../../../core/contract/encoding.ts";
import { DAY_MS } from "../../../core/contract/time-units.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { sessions } from "../../../core/kernel/schema.ts";

const SESSION_BYTES = 32;
const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * DAY_MS;
const SESSION_MAX_AGE_SECONDS = SESSION_MS / 1000;

export interface StartedSession {
  readonly id: string;
  readonly maxAge: number;
}

interface PreparedSession extends StartedSession {
  readonly digest: string;
  readonly expiresAt: number;
}

export function prepareSession(crypto: Crypto): PreparedSession {
  const id = randomSecret(crypto, SESSION_BYTES);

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

export function sessionWrites(db: Database, session: Readonly<PreparedSession>) {
  return [
    db.delete(sessions).where(lt(sessions.expiresAt, Date.now())),
    insertSession(db, session),
  ] as const;
}

export function replaceSessionWrites(db: Database, session: Readonly<PreparedSession>) {
  return [endAllSessions(db), insertSession(db, session)] as const;
}

export function sessionIsLive(
  crypto: Crypto,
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

type SessionCheck = { readonly valid: boolean };

export async function checkSession(ports: Ports, id: string): Promise<SessionCheck> {
  const now = Date.now();
  const digest = digestOf(ports.crypto, id);
  const [row] = await ports.db.select().from(sessions).where(eq(sessions.digest, digest));

  if (row === undefined) {
    return { valid: false };
  }

  if (row.expiresAt <= now) {
    await ports.db.delete(sessions).where(eq(sessions.digest, digest));

    return { valid: false };
  }

  return { valid: true };
}

export async function endSession(ports: Ports, id: string): Promise<void> {
  await ports.db.delete(sessions).where(eq(sessions.digest, digestOf(ports.crypto, id)));
}
