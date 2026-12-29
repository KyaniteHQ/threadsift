import type { RedditRef } from "../../../core/contract/links.ts";
import {
  FORBIDDEN,
  NEW_WINDOW,
  NO_ANSWER,
  RATE_LIMITED,
  afterRequest,
  isSignedOut,
  mayAsk,
  pauseForSpacing,
  windowFits,
} from "../../../core/contract/reddit-http.ts";
import type { RedditAnswer } from "../../../core/contract/reddit-http.ts";
import { FILL_DEADLINE_MS, REQUEST_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import {
  THREAD_QUERY,
  fillAnswers,
  hiddenIn,
  permalinkPath,
} from "../../../core/contract/thread-fill.ts";
import { loggable, report, reportFailure } from "../../../core/kernel/failure-log.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import type { RedditThread } from "../../source/core/stored-thread.ts";
import { WAIT_CHECK_MS, holdsTurn, turnHeldBy } from "./reddit-account-queue.ts";
import type { TurnRun } from "./reddit-account-queue.ts";
import {
  clearRefusals,
  countRefusal,
  expireAccount,
  limitedUntilOf,
  recordWindow,
  resetAtOf,
  windowRecordOf,
} from "./reddit-account-states.ts";
import type { WindowRecord } from "./reddit-account-states.ts";
import { checkSession } from "./reddit-account.ts";
import { parseRedditThread } from "./reddit-json.ts";
import { answerOf, redditSessionGet } from "./reddit-session.ts";

type AccountThread =
  | { readonly kind: "thread"; readonly thread: RedditThread }
  | { readonly kind: "waiting"; readonly until: number; readonly limited: boolean }
  | { readonly kind: "fallback" };

type FillPorts = Pick<Ports, "db" | "secrets" | "jobs" | "network">;

export interface HeldAccount {
  readonly run: TurnRun;
  readonly session: string;
  readonly sealedSession: string;
  readonly lastRequestAt: number | null;
}

interface Run {
  readonly ports: FillPorts;
  readonly held: Readonly<HeldAccount>;
  readonly ref: Readonly<RedditRef>;
  readonly lastAttempt: boolean;
  readonly deadline: AbortSignal;
  readonly startedAt: number;
  readonly elapsedMs: () => number;
  readonly answerFor: (path: string, deadlineMs: number) => Promise<RedditAnswer>;
}

const FALLBACK: AccountThread = { kind: "fallback" };

function firstPathOf({ postId, commentId }: Readonly<RedditRef>): string {
  const target = commentId === undefined ? postId : `${postId}/_/${commentId}`;

  return `/comments/${target}.json?${THREAD_QUERY}`;
}

function logged(
  run: Readonly<Run>,
  result: string,
  facts: Readonly<{ requests: number; status: number; left: string | number | null }>,
): void {
  report("reddit-fill", {
    result: loggable(result),
    requests: facts.requests,
    status: facts.status,
    remaining: typeof facts.left === "string" ? loggable(facts.left) : (facts.left ?? -1),
    elapsedMs: run.elapsedMs(),
  });
}

function loggedFirst(run: Readonly<Run>, result: string, first: Readonly<RedditAnswer>): void {
  logged(run, result, { requests: 1, status: first.status, left: first.remaining });
}

function holds({ ports, held }: Readonly<Run>): Promise<boolean> {
  return holdsTurn(ports.db, held.run, held);
}

function record({ ports, held }: Readonly<Run>, change: Readonly<WindowRecord>): Promise<void> {
  return recordWindow(ports.db, held, change, Date.now(), turnHeldBy(held.run));
}

function limitedAtFirst(run: Readonly<Run>, first: Readonly<RedditAnswer>): AccountThread {
  const now = Date.now();

  logged(run, "limited", { requests: 1, status: first.status, left: 0 });

  if (run.lastAttempt) return FALLBACK;

  return {
    kind: "waiting",
    until: Math.min(limitedUntilOf(first, now), now + WAIT_CHECK_MS),
    limited: true,
  };
}

async function sessionAnswered(
  run: Readonly<Run>,
  first: Readonly<RedditAnswer>,
  verdict: Awaited<ReturnType<typeof checkSession>>,
): Promise<string> {
  const { ports, held } = run;

  if (verdict.answer !== null) await record(run, windowRecordOf(verdict.answer));

  if (verdict.verdict === "logged-out") {
    await expireAccount(ports, held, run, Date.now());

    return "logged-out";
  }

  if (verdict.verdict === "ok") {
    await clearRefusals(ports.db, held, run, Date.now());

    return "refused";
  }

  if (
    verdict.verdict === "blocked" &&
    first.status === FORBIDDEN &&
    verdict.answer?.status === FORBIDDEN
  ) {
    return (await countRefusal(
      ports,
      held,
      { thread: run.ref.postId, startedAt: run.startedAt },
      Date.now(),
    )) === "expired"
      ? "logged-out"
      : "refused";
  }

  return "refused";
}

async function refusedAtFirst(
  run: Readonly<Run>,
  first: Readonly<RedditAnswer>,
): Promise<AccountThread> {
  const budget = afterRequest(NEW_WINDOW, first.remaining);

  if (!mayAsk(budget)) {
    loggedFirst(run, "refused", first);

    return FALLBACK;
  }

  await pauseForSpacing({ lastRequestAt: Date.now() }, run.deadline);

  if (!(await holds(run))) {
    loggedFirst(run, "stopped", first);

    return FALLBACK;
  }

  const result = await sessionAnswered(
    run,
    first,
    await checkSession(run.ports.network, run.held.session, run.deadline),
  );

  logged(run, result, { requests: 2, status: first.status, left: first.remaining });

  return FALLBACK;
}

async function waitForWindow(
  run: Readonly<Run>,
  first: Readonly<RedditAnswer>,
): Promise<AccountThread> {
  await record(run, { left: 0, reset: first.reset, retryAfter: null, limited: false });
  loggedFirst(run, "budget", first);

  return { kind: "waiting", until: resetAtOf(first.reset, Date.now()), limited: false };
}

async function filledThread(
  run: Readonly<Run>,
  first: Readonly<RedditAnswer>,
  hidden: ReadonlyArray<string>,
): Promise<AccountThread> {
  const { postId } = run.ref;

  const filled = await fillAnswers(
    run.answerFor,
    { addressFor: (commentId) => permalinkPath(postId, commentId), postId, first, hidden },
    {
      deadlineMs: FILL_DEADLINE_MS,
      signal: run.deadline,
      mayContinue: () => holds(run),
    },
  );

  await record(run, {
    left: filled.window.left,
    reset: filled.last.reset ?? null,
    retryAfter: filled.last.retryAfter ?? null,
    limited: filled.rateLimited,
  });

  const parsed = parseRedditThread(filled.answers, run.ref);

  logged(run, parsed.kind === "thread" ? "filled" : "refused-content", {
    requests: filled.window.sent,
    status: filled.last.status,
    left: filled.window.left,
  });

  return parsed.kind === "thread" ? { kind: "thread", thread: parsed.thread } : FALLBACK;
}

async function afterFirst(
  run: Readonly<Run>,
  first: Readonly<RedditAnswer>,
): Promise<AccountThread> {
  await record(run, windowRecordOf(first));

  if (first.status === RATE_LIMITED) return limitedAtFirst(run, first);

  if (isSignedOut(first.status)) return refusedAtFirst(run, first);

  const hidden = hiddenIn(first, run.ref.postId);

  if (hidden === null) {
    loggedFirst(run, "failed", first);

    return FALLBACK;
  }

  await clearRefusals(run.ports.db, run.held, run, Date.now());

  return windowFits(first.remaining, hidden)
    ? filledThread(run, first, hidden)
    : waitForWindow(run, first);
}

export async function accountThread(
  ports: Readonly<FillPorts>,
  held: Readonly<HeldAccount>,
  ref: Readonly<RedditRef>,
  { lastAttempt, deadline }: Readonly<Pick<Run, "lastAttempt" | "deadline">>,
): Promise<AccountThread> {
  const answerFor = async (path: string, deadlineMs: number): Promise<RedditAnswer> => {
    try {
      return await answerOf(
        await redditSessionGet(
          ports.network,
          path,
          held.session,
          AbortSignal.any([deadline, AbortSignal.timeout(deadlineMs)]),
        ),
      );
    } catch (cause) {
      reportFailure({ event: "reddit-request-failed", fields: {} }, cause);

      return NO_ANSWER;
    }
  };

  const began = performance.now();
  const run: Run = {
    ports,
    held,
    ref,
    lastAttempt,
    deadline,
    startedAt: Date.now(),
    elapsedMs: () => Math.round(performance.now() - began),
    answerFor,
  };

  await pauseForSpacing(held, deadline);

  if (!(await holds(run))) return FALLBACK;

  return afterFirst(run, await answerFor(firstPathOf(ref), REQUEST_DEADLINE_MS));
}
