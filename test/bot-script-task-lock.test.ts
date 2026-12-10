import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

import { TaskReadSchema } from "../src/features/bot/core/ai-task-read.ts";
import { until } from "./bot-script-run.ts";
import { ScriptWorld } from "./bot-script-world.ts";
import { acceptedByBot, pastDeadline, picksFor } from "./bot-task-fixtures.ts";
import { silent } from "./loopback-server.ts";

const HOUR_MS = 60 * 60 * 1000;
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

const LOCK_FREE = 'exec 8> "$2"; if flock -n 8; then echo free; else echo held; fi';

describe("the script runs the task commands of one task one at a time and ends every run with one word", () => {
  let world: ScriptWorld;

  const run = async (args: ReadonlyArray<string>, env = world.env()) =>
    (await world.folder.run(args, env)).word;

  const lockOf = (id: number) => join(world.folder.path, "tmp", `open-${String(id)}.lock`);

  before(async () => {
    world = await ScriptWorld.start();
  });

  beforeEach(() => {
    world.reset();
  });

  after(() => world.close());

  it("opens a task in one of two runs of one event and answers already-open in the other while another process holds the lock", async () => {
    const task = await world.result();
    const { holder, release } = await world.folder.holding(
      lockOf(task.id),
      join(world.folder.taskFolder(task.id), "token"),
    );
    const runs = Promise.all([
      world.opened(task, "related_pick"),
      world.opened(task, "related_pick"),
    ]);

    await world.folder.blockedOn(lockOf(task.id), 2);
    release();

    assert.equal((await holder).word, "absent");
    assert.deepEqual((await runs).toSorted(), [
      "already-open",
      `ok ${String(task.id)} related_pick`,
    ]);
  });

  it("answers a task once when two runs answer it while another process holds the lock, and the second finds no credential", async () => {
    const task = await world.result();
    const id = String(task.id);
    const answers = JSON.stringify(picksFor(world.candidate));

    assert.equal(await world.opened(task, "related_pick"), `ok ${id} related_pick`);

    const { holder, release } = await world.folder.holding(
      lockOf(task.id),
      join(world.folder.taskFolder(task.id), "token"),
    );
    const answerFiles = [
      await world.folder.made("answer", answers),
      await world.folder.made("answer", answers),
    ];
    const runs = Promise.all(answerFiles.map((answerFile) => run(["task-answer", id, answerFile])));

    await world.folder.blockedOn(lockOf(task.id), 2);
    release();

    assert.equal((await holder).word, "present");
    assert.deepEqual((await runs).toSorted(), ["bad-input", "ok"]);
  });

  it("takes over a task that was closed for an older credential: the done marker goes, the task file is replaced and the new credential is stored", async () => {
    const task = await world.result();
    const id = String(task.id);
    const file = join(world.folder.taskFolder(task.id), "task.json");

    pastDeadline(world.instance, task.id);
    assert.equal(await world.opened(task, "related_pick"), "closed");
    assert.equal(world.folder.fileOf(task.id, "done"), sha256(task.token));

    const resent = acceptedByBot(world.instance, task.id);

    world.instance.database.exec(
      "update ai_tasks set deadline = ? where id = ?",
      Date.now() + HOUR_MS,
      task.id,
    );
    writeFileSync(file, '{"stale":true}');
    assert.equal(await world.opened(resent, "related_pick"), `ok ${id} related_pick`);
    assert.equal(world.folder.fileOf(task.id, "done"), null);
    assert.equal(world.folder.fileOf(task.id, "token"), resent.token);
    assert.equal(
      TaskReadSchema.parse(JSON.parse(world.folder.fileOf(task.id, "task.json") ?? "")).taskId,
      task.id,
    );
  });

  it("stores the credential of a takeover last: a takeover that fails before its end prints failed, keeps the old credential and asks the Instance again at the next resend", async () => {
    const task = await world.result();
    const id = String(task.id);

    assert.equal(await world.opened(task, "related_pick"), `ok ${id} related_pick`);

    const resent = acceptedByBot(world.instance, task.id);

    mkdirSync(join(world.folder.taskFolder(task.id), "done", "blocked"), { recursive: true });
    assert.equal(await world.opened(resent, "related_pick"), "failed");
    assert.equal(world.folder.fileOf(task.id, "token"), task.token);
    assert.equal(await world.opened(resent, "related_pick"), "failed");
  });

  it("keeps the stored credential and writes no done marker when an event with another credential finds the task closed", async () => {
    const task = await world.result();
    const id = String(task.id);

    assert.equal(await world.opened(task, "related_pick"), `ok ${id} related_pick`);

    const resent = acceptedByBot(world.instance, task.id);

    pastDeadline(world.instance, task.id);
    assert.equal(await world.opened(resent, "related_pick"), "closed");
    assert.equal(world.folder.fileOf(task.id, "token"), task.token);
    assert.equal(world.folder.fileOf(task.id, "done"), null);
  });

  it("prints failed and names the wait when another process holds the lock of the task for 20 seconds", async () => {
    const task = await world.result();
    const { holder, release } = await world.folder.holding(
      lockOf(task.id),
      join(world.folder.taskFolder(task.id), "token"),
    );
    const event = world.folder.event(world.eventOf(task, "related_pick"));
    const ran = await world.folder.run(["task-open", event], world.env());

    release();
    assert.equal((await holder).word, "absent");
    assert.deepEqual([ran.word, ran.code], ["failed", 2]);
    assert.match(ran.reasons, /another run held the task for 20 seconds/u);
  });

  it("keeps the agent token and task credential off child command lines", async () => {
    const agent = "agent-command-line-canary";
    const task = { id: 123, token: "task-command-line-canary" };
    const event = world.folder.event(world.eventOf(task, "related_pick"));
    const server = await silent();
    const env = world.env(server.url, agent);

    const childCommands = (pid: string): Array<string> => {
      const children = readFileSync(`/proc/${pid}/task/${pid}/children`, "utf8").trim();
      return children
        .split(/\s+/u)
        .filter(Boolean)
        .flatMap((child) =>
          [readFileSync(`/proc/${child}/cmdline`, "utf8")].concat(childCommands(child)),
        );
    };

    const exposed: Array<string> = [];
    const runs = [["check"], ["task-open", event]].map((args) => world.folder.launched(args, env));
    try {
      await until(() => server.open() === runs.length, "both curl requests reached the listener");
      for (const running of runs) {
        const commands = childCommands(String(running.pid()));
        assert.ok(commands.some((command) => /(?:^|\/)curl\0/u.test(command)));
        if (commands.some((command) => command.includes(agent))) exposed.push("agent token");
        if (commands.some((command) => command.includes(task.token))) {
          exposed.push("task credential");
        }
      }
    } finally {
      for (const running of runs) running.signal("SIGTERM");
      await server.stop();
      await Promise.all(runs.map((running) => running.ran));
    }
    assert.deepEqual(exposed, [], "credentials found in child command lines");
  });

  const stopping = (signal: NodeJS.Signals, code: number) =>
    it(`prints one failed, leaves no part file, no curl and no lock when ${signal} stops a run that waits for an Instance that never answers`, async () => {
      const task = await world.result();
      const server = await silent();
      const event = world.folder.event(world.eventOf(task, "related_pick"));
      const running = world.folder.launched(["task-open", event], world.env(server.url));

      try {
        await until(() => server.open() === 1, "the run reached the Instance");
        running.signal(signal);
        await until(() => running.ended(), "the run ended");

        const ran = await running.ran;

        assert.deepEqual([ran.word, ran.code], ["failed", code]);
        await until(() => server.open() === 0, "the request of the run ended");
        assert.deepEqual(
          world.folder.tree().filter((entry) => entry.includes(".part")),
          [],
        );
        assert.equal((await world.folder.script(LOCK_FREE, lockOf(task.id))).word, "free");
      } finally {
        await server.stop();
      }
    });

  stopping("SIGTERM", 143);
  stopping("SIGINT", 130);

  it("frees the lock when a run is killed while its request is open", async () => {
    const task = await world.result();
    const server = await silent();
    const event = world.folder.event(world.eventOf(task, "related_pick"));
    const running = world.folder.launched(["task-open", event], world.env(server.url));

    try {
      await until(() => server.open() === 1, "the run reached the Instance");
      running.signal("SIGKILL");
      await running.ran;
      assert.equal((await world.folder.script(LOCK_FREE, lockOf(task.id))).word, "free");
    } finally {
      await server.stop();
    }
  });
});
