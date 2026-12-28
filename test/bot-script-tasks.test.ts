import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

import { TaskReadSchema } from "../src/features/ai/core/ai-task-read.ts";
import {
  FIRST,
  LATER,
  argumentsOf,
  filesUnder,
  routesIn,
  scriptOf,
} from "./bot-script-commands.ts";
import { ScriptWorld } from "./bot-script-world.ts";
import { picksFor } from "./bot-task-fixtures.ts";
import { everyOrder } from "./bot-task-orders.ts";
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

  it("keeps its promises in every order of the task commands", async () => {
    await everyOrder(world, routesIn(scriptOf(world.folder)));
  });

  const writtenBy = async (name: string, names: typeof FIRST) => {
    const args = argumentsOf(world.folder, name, world.address, names);
    const before = new Set(filesUnder(world.folder, "tmp"));

    assert.equal(await run(args), READS[name]?.says, `${name} did not succeed`);

    return filesUnder(world.folder, "tmp").filter((file) => !before.has(file));
  };

  const READS: Readonly<Record<string, { readonly says: string; readonly writes: RegExp | null }>> =
    {
      "bookmarks-cursor": { says: "ok", writes: /^\.bookmarks-[0-9a-f]+ /u },
      check: { says: "ok", writes: null },
      search: { says: "none", writes: /^search-[0-9a-f]+\.json /u },
      topics: { says: "ok", writes: /^topics-[0-9a-f]+\.json /u },
    };

  it("keeps what one run of a read wrote when the same command runs again", async () => {
    const reads = routesIn(scriptOf(world.folder)).flatMap(({ name, method, credential }) =>
      method === "GET" && credential === "agent" ? [name] : [],
    );

    assert.deepEqual(
      reads.toSorted(),
      Object.keys(READS).toSorted(),
      "say in READS which file the new read writes",
    );

    for (const [name, { writes }] of Object.entries(READS)) {
      const first = await writtenBy(name, FIRST);
      const later = await writtenBy(name, LATER);
      const now = new Set(filesUnder(world.folder, "tmp"));

      for (const written of [first, later]) {
        const made = writes === null ? written : written.filter((file) => writes.test(file));

        assert.equal(
          made.length,
          writes === null ? 0 : 1,
          `${name} wrote ${written.map((file) => file.split(" ")[0]).join(", ")}`,
        );
      }

      assert.deepEqual(
        first.filter((file) => !now.has(file)),
        [],
        `a second ${name} replaced a file`,
      );
    }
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
