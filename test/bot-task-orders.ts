import assert from "node:assert/strict";
import { readFileSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { taskFiles } from "./bot-script-commands.ts";
import { until } from "./bot-script-run.ts";
import type { ScriptWorld } from "./bot-script-world.ts";
import { acceptedByBot, picksFor } from "./bot-task-fixtures.ts";
import { listening } from "./loopback-server.ts";

export const DRIVEN: Readonly<Record<string, string>> = {
  "task-open": "deliver",
  "task-answer": "answer",
  "task-intake": "the task-answer of an X link task",
  "task-error": "error",
};

const OPERATIONS = ["deliver", "resend", "answer", "error", "twice", "overtaken"] as const;

type Operation = (typeof OPERATIONS)[number];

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
    await until(() => held > 0 || early.ended(), "the first run asked the Instance");
    const late = world.folder.launched(second(), env);

    await until(
      () => held > 1 || late.ended() || waitsForLock(late.pid()),
      "the second run ran beside the first",
    );
    gate.resolve(null);

    const words = [(await early.ran).word, (await late.ran).word];

    return { words, held };
  } finally {
    gate.resolve(null);
    await server.stop();
  }
}

class OneTask {
  lost = false;
  private readonly trace: Array<string> = [];
  private opened: string | null = null;
  private readonly answered = new Set<string>();
  private token: string;
  private readonly world: ScriptWorld;
  private readonly id: number;
  private readonly broken: Map<string, string>;

  constructor(
    world: ScriptWorld,
    task: Readonly<{ id: number; token: string }>,
    broken: Map<string, string>,
  ) {
    this.broken = broken;
    this.world = world;
    this.id = task.id;
    this.token = task.token;
  }

  get state(): string {
    const task = this.opened === null ? "closed" : this.opened === this.token ? "open" : "stale";

    const files = taskFiles(this.world.folder, this.id).map((file) => file.split(" ")[0]);

    return [task, this.answered.has(this.token) ? "done" : "new", ...files].join(" ");
  }

  get applicable(): ReadonlyArray<Operation> {
    return OPERATIONS.filter((each) => each !== "overtaken" || this.opened === this.token);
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

    await steps[operation]();
  }

  private holds(actual: unknown, expected: unknown, promise: string): void {
    const name = this.answered.size === 0 ? promise : `${promise}, on a task answered before`;

    if (isDeepStrictEqual(actual, expected)) return;

    this.lost = true;

    if (!this.broken.has(name)) {
      const got = `got ${String(actual)}, wanted ${String(expected)}`;

      this.broken.set(name, `${this.trace.join(", ")}: ${got}`);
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

    return ["task-open", this.world.folder.event(this.world.eventOf(task, "related_pick"))];
  }

  private answerFile(): string {
    const answer = JSON.stringify(picksFor(this.world.candidate));

    return this.world.folder.tmpFile("answer", answer);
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

    this.holds(word, `ok ${String(this.id)} related_pick`, "a new credential opens the task");
    this.holds(this.storedToken(), this.token, "its credential is stored");
    this.opened = this.token;
    await this.delivered();
  }

  private async settled(args: ReadonlyArray<string>): Promise<void> {
    const before = taskFiles(this.world.folder, this.id);
    const stale = this.opened === this.token ? "ok" : "unauthorized";
    const word = await this.wordOf(args);

    this.holds(word, this.opened === null ? "bad-input" : stale, "only an open task is answered");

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

    const opened = `ok ${String(this.id)} related_pick`;

    this.holds(words.toSorted(), ["already-open", opened], "one of two runs opens the task");
    this.holds(held, 1, "and only that one asks the Instance");
    this.opened = this.token;
  }

  private async overtaken(): Promise<void> {
    const answered = this.token;
    const asked = new Date(Date.now() - SLOW_ANSWER_MS);
    utimesSync(join(this.world.folder.taskFolder(this.id), "task.json"), asked, asked);

    const { words } = await overlapped(
      this.world,
      "POST",
      ["task-answer", String(this.id), this.answerFile()],
      () => {
        this.resent();

        return this.delivery();
      },
    );

    this.holds(words, ["ok", `ok ${String(this.id)} related_pick`], "both runs finish");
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

async function explored(
  world: ScriptWorld,
  seen: Map<string, Visited>,
  broken: Map<string, string>,
): Promise<void> {
  const before = triedIn(seen);

  await walked(new OneTask(world, await world.result(), broken), seen);

  if (untriedIn(seen) > 0 && triedIn(seen) > before) await explored(world, seen, broken);
}

export async function everyOrder(world: ScriptWorld): Promise<void> {
  const seen = new Map<string, Visited>();
  const broken = new Map<string, string>();

  await explored(world, seen, broken);

  assert.deepEqual(Object.fromEntries(broken), {}, "promises that an order of the commands broke");
  assert.equal(untriedIn(seen), 0, "every operation ran in every state that was reached");
}
