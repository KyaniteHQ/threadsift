import assert from "node:assert/strict";
import { once } from "node:events";
import { Worker } from "node:worker_threads";

import { it } from "vitest";

import { topics } from "../src/core/schema/schema.ts";
import { instanceDatabase } from "./instance-database.ts";

const HELD_MS = 1500;

const HOLDER = `
const { DatabaseSync } = require("node:sqlite");
const { parentPort, workerData } = require("node:worker_threads");
const database = new DatabaseSync(workerData.file);
database.exec("begin immediate");
parentPort.postMessage("held");
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, workerData.heldMs);
database.exec("commit");
database.close();
`;

it("waits for another process that is writing instead of failing", async () => {
  using database = instanceDatabase();

  const holder = new Worker(HOLDER, {
    eval: true,
    workerData: { file: database.file, heldMs: HELD_MS },
  });
  const ended = once(holder, "exit");

  await once(holder, "message");

  const asked = performance.now();

  await database.db.insert(topics).values({ key: "late", name: "Late" });
  assert.ok(performance.now() - asked > HELD_MS / 2, "the write had to wait");
  await ended;
});
