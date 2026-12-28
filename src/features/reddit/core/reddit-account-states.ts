import { and, eq, exists, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { REDDIT_WAIT } from "../../../core/contract/job-contract.ts";
import { RATE_LIMITED, leftOf, millisecondsOf } from "../../../core/contract/reddit-http.ts";
import type { RedditAnswer } from "../../../core/contract/reddit-http.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { writeWakingFetches } from "../../../core/jobs/job-waiting.ts";
import { rowById } from "../../../core/kernel/database.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { evenIfOvertaken } from "../../../core/kernel/guards.ts";
import { retryAfterMs } from "../../../core/kernel/retry-after.ts";
import { ACCOUNT_ROW, redditAccount } from "../../../core/schema/reddit-account-tables.ts";
import type { AccountRow } from "../../../core/schema/reddit-account-tables.ts";
import { WAIT_CHECK_MS, accountIdle } from "./reddit-account-queue.ts";

type WakePorts = Pick<JobPorts, "db" | "jobs">;

const REFUSALS_TO_EXPIRE = 3;

const NO_REFUSALS = { refusedCount: 0, refusedThreads: "[]" } as const;

const MAX_LIMIT_MS = 3_600_000;

const LIMIT_FLOOR_MS = 60_000;

export function limitedUntilOf(
  { reset, retryAfter }: Readonly<Pick<RedditAnswer, "reset" | "retryAfter">>,
  now: number,
): number {
  const wait = Math.max(
    millisecondsOf(reset) ?? 0,
    retryAfterMs(retryAfter, now) ?? 0,
    LIMIT_FLOOR_MS,
  );

  return now + Math.min(wait, MAX_LIMIT_MS);
}

function usableResetMs(reset: string | null): number | null {
  const wait = millisecondsOf(reset);

  return wait === null || wait <= 0 ? null : wait;
}

export function resetAtOf(reset: string | null, now: number): number {
  return now + Math.min(usableResetMs(reset) ?? WAIT_CHECK_MS, WAIT_CHECK_MS);
}

export function accountRow(db: Database): Promise<AccountRow | null> {
  return rowById(db, redditAccount, ACCOUNT_ROW);
}

export type AccountSession = Readonly<Pick<AccountRow, "sealedSession">>;

function ofSession({ sealedSession }: AccountSession) {
  return and(eq(redditAccount.id, ACCOUNT_ROW), eq(redditAccount.sealedSession, sealedSession));
}

export interface AnswerOf {
  readonly startedAt: number;
}

function stateOlderThan({ startedAt }: Readonly<AnswerOf>) {
  return lt(redditAccount.stateAt, startedAt);
}

export interface WindowRecord extends Pick<RedditAnswer, "reset" | "retryAfter"> {
  readonly left: number | null;
  readonly limited: boolean;
}

export function windowRecordOf(answer: Readonly<RedditAnswer>): WindowRecord {
  return {
    left: leftOf(answer.remaining),
    reset: answer.reset,
    retryAfter: answer.retryAfter,
    limited: answer.status === RATE_LIMITED,
  };
}

function windowResetOf(resetMs: number | null, emptied: boolean, now: number) {
  if (resetMs !== null) return now + Math.min(resetMs, MAX_LIMIT_MS);

  return emptied
    ? sql`case when ${redditAccount.windowResetsAt} > ${now} then ${redditAccount.windowResetsAt} else ${now + WAIT_CHECK_MS} end`
    : undefined;
}

export async function recordWindow(
  db: Database,
  session: AccountSession,
  { left, reset, retryAfter, limited }: Readonly<WindowRecord>,
  now: number,
): Promise<void> {
  const windowRemaining = limited ? 0 : left === null ? undefined : Math.floor(left);

  await db
    .update(redditAccount)
    .set({
      lastRequestAt: now,
      windowRemaining,
      limitedUntil: limited ? limitedUntilOf({ reset, retryAfter }, now) : undefined,
      windowResetsAt: windowResetOf(usableResetMs(reset), !limited && windowRemaining === 0, now),
    })
    .where(ofSession(session));
}

export async function connectAccount(
  ports: Readonly<WakePorts>,
  sealedSession: string,
  now: number,
): Promise<void> {
  const fresh = {
    sealedSession,
    state: "connected",
    stateAt: now,
    limitedUntil: null,
    windowRemaining: null,
    windowResetsAt: null,
    ...NO_REFUSALS,
    connectedAt: now,
  } as const;

  await writeWakingFetches(ports, REDDIT_WAIT, {
    writes: [
      evenIfOvertaken(
        ports.db
          .insert(redditAccount)
          .values({ id: ACCOUNT_ROW, ...fresh })
          .onConflictDoUpdate({ target: redditAccount.id, set: fresh }),
      ),
    ],
    when: accountIdle(now),
    now,
  });
}

export async function confirmAccount(
  db: Database,
  session: AccountSession,
  request: Readonly<AnswerOf>,
  now: number,
): Promise<void> {
  await db
    .update(redditAccount)
    .set({
      state: "connected",
      stateAt: sql`case when ${redditAccount.state} = 'expired' then ${now} else ${redditAccount.stateAt} end`,
      ...NO_REFUSALS,
      refusalsClearedAt: now,
    })
    .where(
      and(ofSession(session), or(eq(redditAccount.state, "connected"), stateOlderThan(request))),
    );
}

function expiredSession(db: Database, session: AccountSession): SQL {
  return exists(
    db
      .select({ one: sql`1` })
      .from(redditAccount)
      .where(and(ofSession(session), eq(redditAccount.state, "expired"))),
  );
}

export async function expireAccount(
  ports: Readonly<WakePorts>,
  session: AccountSession,
  request: Readonly<AnswerOf>,
  now: number,
): Promise<void> {
  await writeWakingFetches(ports, REDDIT_WAIT, {
    writes: [
      ports.db
        .update(redditAccount)
        .set({ state: "expired", stateAt: now })
        .where(
          and(ofSession(session), eq(redditAccount.state, "connected"), stateOlderThan(request)),
        ),
    ],
    when: expiredSession(ports.db, session),
    now,
  });
}

export async function disconnectAccount(ports: Readonly<WakePorts>, now: number): Promise<void> {
  await writeWakingFetches(ports, REDDIT_WAIT, {
    writes: [
      evenIfOvertaken(ports.db.delete(redditAccount).where(eq(redditAccount.id, ACCOUNT_ROW))),
    ],
    now,
  });
}

export async function clearRefusals(
  db: Database,
  session: AccountSession,
  request: Readonly<AnswerOf>,
  now: number,
): Promise<void> {
  await db
    .update(redditAccount)
    .set({ ...NO_REFUSALS, refusalsClearedAt: now })
    .where(and(ofSession(session), eq(redditAccount.state, "connected"), stateOlderThan(request)));
}

export async function countRefusal(
  ports: Readonly<WakePorts>,
  session: AccountSession,
  { thread, startedAt }: Readonly<{ thread: string; startedAt: number }>,
  now: number,
): Promise<"counted" | "ignored" | "expired"> {
  const current = redditAccount.refusedThreads;

  const known = sql`exists (select 1 from json_each(${current}) where value = ${thread})`;

  const threads = sql`case when ${known} then ${current} else json_insert(${current}, '$[#]', ${thread}) end`;

  const count = sql`json_array_length(${threads})`;

  const counting = ports.db
    .update(redditAccount)
    .set({
      refusedThreads: threads,
      refusedCount: count,
      state: sql`case when ${count} >= ${REFUSALS_TO_EXPIRE} then 'expired' else ${redditAccount.state} end`,
      stateAt: sql`case when ${count} >= ${REFUSALS_TO_EXPIRE} then ${now} else ${redditAccount.stateAt} end`,
    })
    .where(
      and(
        ofSession(session),
        eq(redditAccount.state, "connected"),
        or(
          isNull(redditAccount.refusalsClearedAt),
          lte(redditAccount.refusalsClearedAt, startedAt),
        ),
      ),
    )
    .returning({ state: redditAccount.state });

  const resultOf = await writeWakingFetches(ports, REDDIT_WAIT, {
    writes: [counting],
    when: expiredSession(ports.db, session),
    now,
  });
  const [counted] = resultOf?.(counting) ?? [];

  if (counted === undefined) return "ignored";

  return counted.state === "expired" ? "expired" : "counted";
}
