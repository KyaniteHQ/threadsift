import assert from "node:assert/strict";
import { readFileSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { vi } from "vitest";

import { taskFiles } from "./bot-script-commands.ts";
import type { Route } from "./bot-script-commands.ts";
import { SCRIPT_WAIT_MS } from "./bot-script-run.ts";
import type { ScriptWorld } from "./bot-script-world.ts";
import { acceptedByBot, picksFor } from "./bot-task-fixtures.ts";
import { taskRow } from "./bot-task-rows.ts";
import { listening } from "./loopback-server.ts";
import { until } from "./until.ts";

const OPERATIONS = ["deliver", "resend", "answer", "error", "twice", "overtaken"] as const;

type Operation = (typeof OPERATIONS)[number];

interface Sent {
  readonly id: number;
  readonly token: string;
  readonly answer: string;
}

const KINDS = {
  related_pick: async (world: ScriptWorld): Promise<Sent> => ({
    ...(await world.result()),
    answer: JSON.stringify(picksFor(await world.candidate())),
  }),
  x_intake: async (world: ScriptWorld): Promise<Sent> => {
    const { id, token, example } = await world.intake();

    return { id, token, answer: example };
  },
} as const;

type Kind = keyof typeof KINDS;

const DRIVEN: Readonly<Record<string, Readonly<{ kind: Kind; operation: Operation }>>> = {
  "task-open": { kind: "related_pick", operation: "deliver" },
  "task-answer": { kind: "related_pick", operation: "answer" },
  "task-intake": { kind: "x_intake", operation: "answer" },
  "task-error": { kind: "related_pick", operation: "error" },
};

const LOST = "lost";
const SLOW_ANSWER_MS = 2 * 3_600_000;

interface Visited {
  readonly applicable: ReadonlyArray<Operation>;
  readonly to: Map<Operation, string>;
}

function waitsForLock(pid: number): boolean {
  try {
    return readFileSync(`/proc/${String(pid)}/task/${String(pid)}/children`, "utf8")
      .split(" ")
      .filter(Boolean)
      .some((child) => readFileSync(`/proc/${child}/comm`, "utf8") === "flock\n");
  } catch {
    return false;
  }
}

async function overlapped(
  world: ScriptWorld,
  method: "GET" | "POST",
  first: ReadonlyArray<string>,
  second: () => ReadonlyArray<string>,
) {
  const gate = Promise.withResolvers<null>();
  let held = 0;

  const server = await listening(async (request) => {
    const answer = await world.instance.fetch(request);

    if (request.method === method) {
      held += 1;
      await gate.promise;
    }

    return answer;
  });

  try {
    const env = world.env(server.url);
    const early = world.folder.launched(first, env);
    await until(
      () => held > 0 || early.ended(),
      "the first run asked the Instance",
      SCRIPT_WAIT_MS,
    );
    const reached = held > 0;
    const late = world.folder.launched(second(), env);

    await until(
      () => held > 1 || late.ended() || waitsForLock(late.pid()),
      "the second run ran beside the first",
      SCRIPT_WAIT_MS,
    );
    gate.resolve(null);

    const words = [(await early.ran).word, (await late.ran).word];

    return { words, held, reached };
  } finally {
    gate.resolve(null);
    await server.stop();
  }
}

interface Walk {
  readonly world: ScriptWorld;
  readonly kind: Kind;
  readonly broken: Map<string, string>;
  readonly sent: Set<string>;
}

class OneTask {
  lost = false;
  private readonly trace: Array<string> = [];
  private opened: string | null = null;
  private readonly answered = new Set<string>();
  private token: string;
  private readonly walk: Walk;
  private readonly world: ScriptWorld;
  private readonly id: number;
  private readonly answer: string;

  constructor(walk: Walk, task: Sent) {
    this.walk = walk;
    this.world = walk.world;
    this.id = task.id;
    this.token = task.token;
    this.answer = task.answer;
  }

  get state(): string {
    const task = this.opened === null ? "closed" : this.opened === this.token ? "open" : "stale";

    const files = taskFiles(this.world.folder, this.id).map((file) => file.split(" ")[0]);

    return [task, this.answered.has(this.token) ? "done" : "new", ...files].join(" ");
  }

  get applicable(): ReadonlyArray<Operation> {
    const filled = this.walk.kind === "x_intake" && this.answered.size > 0;

    return OPERATIONS.filter((each) => {
      if (each === "overtaken") return this.opened === this.token;

      return !filled || (each !== "resend" && each !== "twice");
    });
  }

  async run(operation: Operation): Promise<void> {
    this.trace.push(operation);

    const steps: Readonly<Record<Operation, () => Promise<void>>> = {
      deliver: () => this.delivered(),
      resend: () => {
        this.resent();

        return Promise.resolve();
      },
      answer: () => this.settled(["task-answer", String(this.id), this.answerFile()]),
      error: () => this.settled(["task-error", String(this.id), "no-answer"]),
      twice: () => this.deliveredTwice(),
      overtaken: () => this.overtaken(),
    };

    const requests = vi.mocked(this.world.instance, { partial: true }).fetch.mock.calls;
    const from = requests.length;

    await steps[operation]();

    for (const [input] of requests.slice(from)) {
      if (typeof input === "string") continue;

      const path = new URL(input.url).pathname.replace(`/${String(this.id)}`, "/{id}");

      this.walk.sent.add(`${this.walk.kind} ${operation} ${input.method} ${path}`);
    }
  }

  private holds(actual: unknown, expected: unknown, promise: string): void {
    const { kind, broken } = this.walk;
    const aged = this.answered.size === 0 ? promise : `${promise}, on a task answered before`;
    const name = kind === "x_intake" ? `${aged}, on an X link task` : aged;

    if (isDeepStrictEqual(actual, expected)) return;

    this.lost = true;

    if (!broken.has(name)) {
      const got = `got ${String(actual)}, wanted ${String(expected)}`;

      broken.set(name, `${this.trace.join(", ")}: ${got}`);
    }
  }

  private resent(): void {
    this.world.instance.database.exec(
      "update ai_tasks set answered_at = null where id = ?",
      this.id,
    );
    ({ token: this.token } = acceptedByBot(this.world.instance, this.id));
  }

  private delivery(): ReadonlyArray<string> {
    const task = { id: this.id, token: this.token };

    return ["task-open", this.world.folder.event(this.world.eventOf(task, this.walk.kind))];
  }

  private answerFile(): string {
    return this.world.folder.tmpFile("answer", this.answer);
  }

  private get openedWord(): string {
    return `ok ${String(this.id)} ${this.walk.kind}`;
  }

  private async wordOf(args: ReadonlyArray<string>): Promise<string> {
    return (await this.world.folder.run(args, this.world.env())).word;
  }

  private storedToken(): string | null {
    return this.world.folder.fileOf(this.id, "token");
  }

  private async delivered(): Promise<void> {
    const before = taskFiles(this.world.folder, this.id);
    const known = this.answered.has(this.token) ? "already-done" : null;
    const expected = known ?? (this.opened === this.token ? "already-open" : null);
    const word = await this.wordOf(this.delivery());

    if (expected !== null) {
      this.holds(word, expected, "a delivery that was taken or answered says so");
      this.holds(taskFiles(this.world.folder, this.id), before, "it leaves the task's files");

      return;
    }

    this.holds(word, this.openedWord, "a new credential opens the task");
    this.holds(this.storedToken(), this.token, "its credential is stored");
    this.opened = this.token;
    await this.delivered();
  }

  private async settled(args: ReadonlyArray<string>): Promise<void> {
    const before = taskFiles(this.world.folder, this.id);
    const sent = this.opened === this.token ? "ok" : "unauthorized";
    const refused = this.walk.kind === "x_intake" && args[0] === "task-error";
    const word = await this.wordOf(args);
    const expected = this.opened === null || refused ? "bad-input" : sent;

    this.holds(word, expected, "only an open task is answered");

    if (word !== "ok") {
      this.holds(taskFiles(this.world.folder, this.id), before, "a refused answer changes nothing");

      return;
    }

    this.answered.add(this.token);
    this.opened = null;
    this.holds(this.storedToken(), null, "an answered task keeps no credential");
  }

  private async deliveredTwice(): Promise<void> {
    if (this.opened === this.token || this.answered.has(this.token)) this.resent();

    const { words, held } = await overlapped(this.world, "GET", this.delivery(), () =>
      this.delivery(),
    );

    this.holds(
      words.toSorted(),
      ["already-open", this.openedWord],
      "one of two runs opens the task",
    );
    this.holds(held, 1, "and only that one asks the Instance");
    this.opened = this.token;
  }

  private async overtaken(): Promise<void> {
    const answered = this.token;
    const asked = new Date(Date.now() - SLOW_ANSWER_MS);
    utimesSync(join(this.world.folder.taskFolder(this.id), "task.json"), asked, asked);

    const { words, reached } = await overlapped(
      this.world,
      "POST",
      ["task-answer", String(this.id), this.answerFile()],
      () => {
        const landed = taskRow(this.world.instance, this.id).answered_at !== null;

        this.holds(landed, true, "the late answer reached the Instance before the resend");
        this.resent();

        return this.delivery();
      },
    );

    this.holds(reached, true, "the first answer is still on its way back at the resend");
    this.holds(words, ["ok", this.openedWord], "both runs finish");
    this.holds(this.storedToken(), this.token, "a late answer leaves the newer credential");
    this.answered.add(answered);
    this.opened = this.token;
  }
}

function towardsUntried(seen: ReadonlyMap<string, Visited>, from: string): Operation | undefined {
  const queue: Array<readonly [string, Operation | undefined]> = [[from, undefined]];
  const reached = new Set([from]);

  for (const [state, first] of queue) {
    const { applicable = [], to = new Map<Operation, string>() } = seen.get(state) ?? {};
    const untried = applicable.find((operation) => !to.has(operation));

    if (untried !== undefined || !seen.has(state)) return first ?? untried;

    for (const [operation, next] of to) {
      if (next === LOST || reached.has(next)) continue;

      reached.add(next);
      queue.push([next, first ?? operation]);
    }
  }

  return undefined;
}

function triedIn(seen: ReadonlyMap<string, Visited>): number {
  return [...seen.values()].reduce((tried, { to }) => tried + to.size, 0);
}

function untriedIn(seen: ReadonlyMap<string, Visited>): number {
  return [...seen.values()].reduce(
    (left, { applicable }) => left + applicable.length,
    -triedIn(seen),
  );
}

async function walked(one: OneTask, seen: Map<string, Visited>): Promise<void> {
  const state = one.state;
  const visited = seen.get(state) ?? { applicable: one.applicable, to: new Map() };

  seen.set(state, visited);

  const operation = towardsUntried(seen, state);

  if (operation === undefined) return;

  await one.run(operation);
  visited.to.set(operation, one.lost ? LOST : one.state);

  if (!one.lost) await walked(one, seen);
}

async function explored(walk: Walk, seen: Map<string, Visited>): Promise<void> {
  const before = triedIn(seen);
  walk.world.reset();

  await walked(new OneTask(walk, await KINDS[walk.kind](walk.world)), seen);

  if (untriedIn(seen) > 0 && triedIn(seen) > before) await explored(walk, seen);
}

export async function everyOrder(world: ScriptWorld, routes: ReadonlyArray<Route>): Promise<void> {
  const broken = new Map<string, string>();
  const sent = new Set<string>();
  const requests = vi.spyOn(world.instance, "fetch");

  for (const kind of ["related_pick", "x_intake"] as const) {
    const seen = new Map<string, Visited>();

    await explored({ world, kind, broken, sent }, seen);
    assert.equal(untriedIn(seen), 0, "every operation ran in every state that was reached");
  }

  requests.mockRestore();
  assert.deepEqual(Object.fromEntries(broken), {}, "promises that an order of the commands broke");

  for (const { name, method, template, credential } of routes) {
    if (credential !== "task") continue;

    const driven = DRIVEN[name];

    assert.ok(driven, `give the task command ${name} an operation in bot-task-orders.ts`);
    assert.ok(
      sent.has(`${driven.kind} ${driven.operation} ${method} ${template}`),
      `no ${driven.operation} on a ${driven.kind} task sent the request of ${name}`,
    );
  }
}
