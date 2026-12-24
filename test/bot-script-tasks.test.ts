import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

import { TaskReadSchema } from "../src/features/bot/core/ai-task-read.ts";
import { ScriptWorld } from "./bot-script-world.ts";
import { picksFor } from "./bot-task-fixtures.ts";
import { taskRow } from "./bot-task-rows.ts";

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

describe("the script opens, answers and reports a task and prints one word for each answer of a real Instance", () => {
  let world: ScriptWorld;

  const run = async (args: ReadonlyArray<string>, env = world.env()) =>
    (await world.folder.run(args, env)).word;

  beforeAll(async () => {
    world = await ScriptWorld.start();
  });

  beforeEach(() => {
    world.reset();
  });

  afterAll(() => world.close());

  it("opens a task from its event into task.json and answers unauthorized or forbidden for a credential that is not the task's", async () => {
    const task = await world.result();
    const foreign = await world.intake();

    assert.equal(await world.opened({ id: task.id, token: foreign.token }, "x"), "unauthorized");
    assert.equal(await world.opened({ id: task.id, token: world.agentToken }, "x"), "forbidden");
    assert.equal(await world.opened({ id: 999_999, token: task.token }, "x"), "unauthorized");
    assert.deepEqual(
      world.folder.tree().filter((entry) => entry.startsWith("tasks/")),
      [],
    );
    assert.equal(await world.opened(task, "related_pick"), `ok ${String(task.id)} related_pick`);

    const read = TaskReadSchema.parse(JSON.parse(world.folder.fileOf(task.id, "task.json") ?? ""));

    assert.deepEqual([read.taskId, read.kind], [task.id, "related_pick"]);
    assert.equal(world.folder.fileOf(task.id, "token"), task.token);
    assert.deepEqual(
      world.folder.tree().filter((entry) => entry.startsWith("tmp/event-")),
      [],
    );
  });

  it("answers a result task, writes the server's reasons for an answer that does not fit, then marks the task done by its credential and answers already-done to the same event", async () => {
    const task = await world.result();
    const id = String(task.id);
    const answers = JSON.stringify(picksFor(world.candidate));

    assert.equal(await world.opened(task, "related_pick"), `ok ${id} related_pick`);
    assert.equal(
      await run(["task-intake", id, await world.folder.made("answer", answers)]),
      "bad-input",
    );
    assert.equal(
      await run(["task-answer", id, await world.folder.made("answer", '{"picks":"none"}')]),
      "invalid",
    );
    assert.match(world.folder.fileOf(task.id, "errors.txt") ?? "", /\S/u);
    assert.equal(taskRow(world.instance, task.id).answered_at, null);
    assert.equal(world.folder.fileOf(task.id, "done"), null);
    const fits = await world.folder.made("answer", answers);

    assert.equal(await run(["task-answer", id, fits]), "ok");
    assert.equal(existsSync(fits), false);
    assert.equal(world.folder.fileOf(task.id, "done"), sha256(task.token));
    assert.equal(world.folder.fileOf(task.id, "token"), null);
    assert.notEqual(taskRow(world.instance, task.id).answered_at, null);
    assert.equal(await world.opened(task, "related_pick"), "already-done");
    assert.equal(
      await run(["task-answer", id, await world.folder.made("answer", answers)]),
      "bad-input",
    );
  });

  it("answers an X link task with an answer written in parts that are split inside an escape sequence and inside a multi-byte character", async () => {
    const task = await world.intake();

    const retitled = task.example.replace(
      '"title":"Backing up SQLite while it is written"',
      '"title":"Yedekleme ğüşiöç"',
    );

    assert.notEqual(retitled, task.example);

    const bytes = Buffer.from(retitled);

    const escape = bytes.indexOf(Buffer.from(String.raw`\"`)) + 1;
    const multibyte = bytes.indexOf(Buffer.from("ğ")) + 1;
    const [first = 0, second = 0] = [escape, multibyte].toSorted((left, right) => left - right);

    assert.ok(first > 0 && second > first);

    const file = await world.folder.madeInParts("answer", [
      bytes.subarray(0, first),
      bytes.subarray(first, second),
      bytes.subarray(second),
    ]);

    assert.deepEqual(readFileSync(file), bytes);
    assert.equal(await world.opened(task, "x_intake"), `ok ${String(task.id)} x_intake`);
    assert.equal(await run(["task-answer", String(task.id), file]), "ok");
    assert.equal(taskRow(world.instance, task.id).state, "done");
  });
});
