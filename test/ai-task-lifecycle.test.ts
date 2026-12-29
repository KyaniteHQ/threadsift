import assert from "node:assert/strict";

import { eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

import {
  abandonedBotTasks,
  answerRefused,
  answerRefusedForResend,
  answeredAiTask,
  chargedAiTask,
  completedAiTask,
  credentialRenewed,
  expireAiTasks,
  failedAiTask,
  givenUpTasks,
  reportedAiTask,
  sentAiTask,
  supersededTasks,
  timedOutAiTask,
} from "../src/core/ai-tasks/ai-task-lifecycle.ts";
import type { AiTaskRow } from "../src/core/ai-tasks/ai-task-state.ts";
import { MERGE_KINDS, WEEKLY_TASK } from "../src/core/contract/proposal-contract.ts";
import { DAY_MS } from "../src/core/contract/time-units.ts";
import { rowById } from "../src/core/kernel/database.ts";
import type { Database } from "../src/core/kernel/database.ts";
import { guardHolds } from "../src/core/kernel/guards.ts";
import { aiTasks } from "../src/core/schema/schema.ts";
import { Instance } from "./instance.ts";

const NOW = 10 * DAY_MS;

const STAGES = {
  unsent: { state: "running", sentAt: null, answeredAt: null },
  sent: { state: "running", sentAt: 1, answeredAt: null },
  answered: { state: "running", sentAt: 1, answeredAt: 2, result: '"given"' },
  reported: { state: "reported", sentAt: 1, answeredAt: null, refusal: "bot-error" },
  done: { state: "done", sentAt: 1, answeredAt: 2, result: '"kept"' },
  failed: { state: "failed", sentAt: 1, answeredAt: null, refusal: "wrong-key" },
} as const satisfies Readonly<Record<string, Partial<AiTaskRow>>>;

type Stage = keyof typeof STAGES;

const NAMES = ["unsent", "sent", "answered", "reported", "done", "failed"] as const;

const WAITING = ["unsent", "sent"] as const;

const RUNNING = [...WAITING, "answered"] as const;

const OPEN = [...RUNNING, "reported"] as const;

const BOT = "grok-bot";

const MODEL = "http";

type Staging = Partial<
  Pick<
    AiTaskRow,
    "executor" | "jobId" | "deadline" | "kind" | "purpose" | "release" | "answerRefusals"
  >
>;

let instance: Instance;

async function stage(name: Stage, staging: Staging = {}): Promise<AiTaskRow> {
  const { db } = instance.core;

  await db.insert(aiTasks).values({
    id: 1,
    kind: "digest",
    inputs: "text",
    context: "context",
    inputRevision: 1,
    executor: BOT,
    deadline: NOW - 1,
    jobId: 7,
    purpose: "work",
    ...staging,
    ...STAGES[name],
  });

  return stored();
}

async function stored(): Promise<AiTaskRow> {
  const task = await rowById(instance.core.db, aiTasks, 1);

  assert.ok(task !== null);

  return task;
}

type Send = (db: Database, task: Readonly<AiTaskRow>) => BatchItem<"sqlite">;

interface Move {
  readonly event: string;
  readonly from: ReadonlyArray<Stage>;
  readonly staging?: Staging;
  readonly send: Send;
  readonly after: Partial<AiTaskRow>;
}

const TIMED_OUT = { state: "failed", result: null, refusal: "timeout" } as const;

const STALE = { state: "failed", result: null, refusal: "stale" } as const;

const THIS = eq(aiTasks.id, 1);

const MOVES: ReadonlyArray<Move> = [
  {
    event: "an answer for a job",
    from: WAITING,
    send: (db, task) => answeredAiTask(db, task, NOW, '"new"'),
    after: { state: "running", answeredAt: NOW, result: '"new"' },
  },
  {
    event: "an answer that no job waits for",
    from: WAITING,
    staging: { jobId: null },
    send: (db, task) => answeredAiTask(db, task, NOW, '"new"'),
    after: { state: "done", answeredAt: NOW, result: '"new"' },
  },
  {
    event: "an error report for a job",
    from: WAITING,
    send: (db, task) => reportedAiTask(db, task, NOW),
    after: { state: "reported", refusal: "bot-error" },
  },
  {
    event: "an error report that no job waits for",
    from: WAITING,
    staging: { jobId: null },
    send: (db, task) => reportedAiTask(db, task, NOW),
    after: { state: "failed", refusal: "bot-error" },
  },
  {
    event: "the charge of a report",
    from: ["reported"],
    send: (db) => chargedAiTask(db, 1),
    after: { state: "failed" },
  },
  {
    event: "a result of the bot",
    from: ["answered"],
    send: (db) => completedAiTask(db, { taskId: 1, result: "new" }),
    after: { state: "done", result: '"new"' },
  },
  {
    event: "a result of a model",
    from: RUNNING,
    staging: { executor: MODEL },
    send: (db) => completedAiTask(db, { taskId: 1, result: "new" }),
    after: { state: "done", result: '"new"' },
  },
  {
    event: "a refusal",
    from: WAITING,
    send: (db) => failedAiTask(db, 1, { reason: "unreachable", status: 500 }),
    after: { state: "failed", result: null, refusal: "unreachable", status: 500 },
  },
  {
    event: "a stale text",
    from: RUNNING,
    send: (db) => failedAiTask(db, 1, { reason: "stale", status: null }),
    after: STALE,
  },
  {
    event: "an unreadable answer",
    from: RUNNING,
    send: (db) => failedAiTask(db, 1, { reason: "no-json", status: null }),
    after: { state: "failed", result: null, refusal: "no-json" },
  },
  {
    event: "the deadline",
    from: WAITING,
    send: (db) => timedOutAiTask(db, 1, NOW).write,
    after: TIMED_OUT,
  },
  {
    event: "the end of its job without an answer",
    from: [...WAITING, "reported"],
    send: (db) => givenUpTasks(db, THIS)[0],
    after: TIMED_OUT,
  },
  {
    event: "the end of its job after an answer",
    from: ["answered"],
    send: (db) => givenUpTasks(db, THIS)[1],
    after: STALE,
  },
  {
    event: "a newer task",
    from: OPEN,
    send: (db) => supersededTasks(db, THIS),
    after: STALE,
  },
  {
    event: "a passed deadline of a model",
    from: [...WAITING, "reported"],
    staging: { executor: MODEL },
    send: (db) => expireAiTasks(db, NOW),
    after: TIMED_OUT,
  },
  {
    event: "a passed deadline of the bot without a job",
    from: [...WAITING, "reported"],
    staging: { jobId: null },
    send: (db) => expireAiTasks(db, NOW),
    after: TIMED_OUT,
  },
  {
    event: "a day past the deadline",
    from: OPEN,
    staging: { deadline: NOW - DAY_MS - 1 },
    send: (db) => expireAiTasks(db, NOW),
    after: TIMED_OUT,
  },
  {
    event: "a new bot address",
    from: RUNNING,
    send: (db) => abandonedBotTasks(db),
    after: { state: "failed", result: null, refusal: "abandoned" },
  },
];

const CASES = MOVES.flatMap((move) =>
  NAMES.map((name) => ({ ...move, name, does: move.from.includes(name) ? "moves" : "leaves" })),
);

beforeAll(async () => {
  instance = await Instance.start();
  await instance.setUp();
});

afterAll(() => instance.close());

beforeEach(async () => {
  await instance.core.db.delete(aiTasks);
});

describe("an AI task moves only from the states its event names", () => {
  it.each(CASES)("$event $does a task that is $name", async ({ name, staging, send, ...move }) => {
    const before = await stage(name, staging);

    await instance.core.db.batch([send(instance.core.db, before)]);

    const kept = name === "reported" ? { refusal: before.refusal } : null;
    const reported = move.after.refusal === "bot-error" ? { sentAt: before.sentAt ?? NOW } : null;

    assert.deepEqual(
      await stored(),
      move.does === "moves"
        ? { ...before, inputs: "", ...move.after, ...kept, ...reported }
        : before,
    );
  });
});

async function unmoved(name: Stage, staging: Staging, send: Send): Promise<void> {
  const before = await stage(name, staging);

  await instance.core.db.batch([send(instance.core.db, before)]);
  assert.deepEqual(await stored(), before);
  await instance.core.db.delete(aiTasks);
}

describe("an AI task stays as it is when only the state fits the event", () => {
  it("waits for its deadline, and a bot task of a job for the job", async () => {
    const { db } = instance.core;

    await unmoved("sent", { deadline: NOW + 1 }, (on) => timedOutAiTask(on, 1, NOW).write);
    await unmoved("sent", { executor: MODEL, deadline: NOW }, (on) => expireAiTasks(on, NOW));
    await unmoved("sent", { deadline: NOW - DAY_MS }, (on) => expireAiTasks(on, NOW));

    await stage("sent");
    assert.equal(await guardHolds(db, timedOutAiTask(db, 1, NOW).holds), true);
    assert.equal(await guardHolds(db, timedOutAiTask(db, 1, 0).holds), false);
  });

  it("outlives a refusal of a lost claim, a new bot for a model and the kinds it keeps", async () => {
    const refusal = { reason: "unreachable", status: null } as const;

    await unmoved("sent", {}, (db) => failedAiTask(db, 1, refusal, sql`0`));
    await unmoved("sent", { executor: MODEL }, (db) => abandonedBotTasks(db));
    await unmoved("sent", { kind: "x-intake" }, (db) => abandonedBotTasks(db, "x-intake"));
    await unmoved("sent", { jobId: null, purpose: "release-wake", release: 1 }, (db) =>
      abandonedBotTasks(db, "x-intake"),
    );
  });
});

describe("an AI task drops the names it was given when it ends", () => {
  it.each(MERGE_KINDS)("for the weekly task of %s", async (kind) => {
    const { db } = instance.core;
    const task = await stage("sent", { kind: WEEKLY_TASK[kind] });

    await answeredAiTask(db, task, NOW, "[]");
    assert.equal((await stored()).context, "context");
    await completedAiTask(db, { taskId: 1, result: [] });
    assert.equal((await stored()).context, null);
  });
});

async function keptTexts() {
  const { context, result } = await stored();

  return { context, result };
}

describe("an AI task about several Items keeps no text of them when it ends", () => {
  const OVERVIEW = JSON.stringify({ current: "The old overview.", items: [{ id: 1, digest: 2 }] });
  const CLEARED = JSON.stringify({ current: null, items: [{ id: 1, digest: 2 }] });

  it.each([
    { kind: "topic_overview", context: OVERVIEW, left: { context: CLEARED, result: null } },
    { kind: "related_pick", context: "[]", left: { context: "[]", result: null } },
    {
      kind: WEEKLY_TASK["items-disagree"],
      context: "[]",
      left: { context: null, result: null },
    },
    {
      kind: WEEKLY_TASK["tag-merge"],
      context: "[]",
      left: { context: null, result: '{"newestId":9}' },
    },
  ] as const)("for the task $kind", async ({ kind, context, left }) => {
    const { db } = instance.core;
    const given = async (name: Stage) => {
      await db.delete(aiTasks);
      await stage(name, { kind });
      await db.update(aiTasks).set({ context });
    };
    await given("answered");
    await completedAiTask(db, { taskId: 1, result: { newestId: 9 } });
    assert.deepEqual(await keptTexts(), left);

    await given("sent");
    await supersededTasks(db, THIS);
    assert.deepEqual(await keptTexts(), { ...left, result: null });
  });
});

describe("an AI task changes inside a state only while that state lasts", () => {
  const WRITES = [
    {
      event: "a send",
      states: ["unsent"],
      send: (db) => sentAiTask(db, 1, NOW),
      after: { sentAt: NOW },
    },
    {
      event: "a new credential",
      states: ["unsent"],
      send: (db) => credentialRenewed(db, 1, "hash"),
      after: { callbackHash: "hash", answerRefusals: 0 },
    },
    {
      event: "a refused answer",
      states: WAITING,
      send: (db) => answerRefused(db, 1),
      after: { answerRefusals: 2 },
    },
  ] as const satisfies ReadonlyArray<{
    event: string;
    states: ReadonlyArray<Stage>;
    send: Send;
    after: Partial<AiTaskRow>;
  }>;

  it.each(
    WRITES.flatMap(({ event, states, send, after }) =>
      NAMES.map((name) => ({
        event,
        send,
        name,
        after,
        does: states.some((state) => state === name) ? "marks" : "leaves",
      })),
    ),
  )("$event $does a task that is $name", async ({ name, send, after, does }) => {
    const before = await stage(name, { answerRefusals: 1 });

    await instance.core.db.batch([send(instance.core.db)]);
    assert.deepEqual(await stored(), does === "marks" ? { ...before, ...after } : before);
  });

  it("makes a task due for another send after its second refused answer", async () => {
    const { db } = instance.core;
    const { deadline } = await stage("sent");
    const refuse = () => answerRefusedForResend(db, 1, sql`1`, NOW);

    await answerRefusedForResend(db, 1, sql`0`, NOW);
    assert.deepEqual(await refuse(), [{ refusals: 1, resend: false }]);
    assert.equal((await stored()).deadline, deadline);
    assert.deepEqual(await refuse(), [{ refusals: 2, resend: true }]);
    assert.equal((await stored()).deadline, NOW);
  });
});
