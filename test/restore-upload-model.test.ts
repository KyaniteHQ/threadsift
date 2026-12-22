import assert from "node:assert/strict";
import { it } from "node:test";

import { listedKeys } from "../src/core/kernel/file-pages.ts";
import { cleanRestoreParts } from "../src/features/restore/core/restore-parts.ts";
import { exportedZip, savedLibrary } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { putPart, restoredDone, restoreStatus } from "./restore-fixtures.ts";
import { fresh, versionedUpload } from "./restore-generation-fixtures.ts";
import { entriesOf, recordLines, withChangeLines, zipOf } from "./zip-fixtures.ts";

async function archives(source: Instance) {
  const { ids } = await savedLibrary(source, { inlineText: 2, fileText: 0 });
  await Promise.all(
    ids.map(async (id) => {
      const { note } = await source.detail(id);
      const saved = await source.send("PUT", `/api/items/${String(id)}/note`, {
        revision: note.revision,
        body: "base" + String(id),
      });
      assert.equal(saved.status, 200);
    }),
  );
  const base = await entriesOf(await exportedZip(source));
  const rows = recordLines(base, "notes");
  const changed = (at: number) => {
    const row = rows[at];
    assert.ok(row !== undefined);
    const line = row.replace("base" + String(at + 1), "pass" + String(at));
    assert.notEqual(row, line);
    return zipOf(withChangeLines(base, 1, "notes", [line]));
  };

  return [changed(0), changed(1)] as const;
}

for (const end of ["start", "cancel"] as const) {
  for (const order of ["before", "during", "after"] as const) {
    it(`selects only the last committed part when a replacement finishes ${order} ${end}`, async (t) => {
      const [a, b] = await archives(await fresh(t));
      assert.equal(a.length, b.length);
      const target = await fresh(t);
      const id = await versionedUpload(target, a);
      const path = `/api/restore/${String(id)}`;
      const { files } = target.core;
      const put = files.put.bind(files);
      const writing = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      const delayed = t.mock.method(files, "put", async (key: string, bytes: Uint8Array) => {
        delayed.mock.restore();
        writing.resolve();
        await release.promise;
        await put(key, bytes);
      });
      const replacement = putPart(target, id, b);
      await writing.promise;
      if (order === "before") {
        release.resolve();
        assert.equal((await replacement).status, 204);
      }
      await cleanRestoreParts(target.core);
      const status = await restoreStatus(target);
      assert.ok(status.state === "uploading");
      assert.deepEqual(status.received, [1]);
      const answer =
        end === "start"
          ? await target.send("POST", path + "/start")
          : await target.send("DELETE", path);
      assert.equal(answer.status, end === "start" ? 202 : 204);
      if (order === "during") release.resolve();
      if (end === "start") await restoredDone(target);
      release.resolve();
      assert.equal((await replacement).status, order === "before" ? 204 : 409);
      await cleanRestoreParts(target.core);
      assert.deepEqual(await listedKeys(files, "restores/"), []);
      if (end === "cancel") {
        assert.equal((await restoreStatus(target)).state, "cancelled");
      } else {
        const notes = await Promise.all(
          [1, 2].map(async (item) => (await target.detail(item)).note.body),
        );
        assert.deepEqual(notes, order === "before" ? ["base1", "pass1"] : ["pass0", "base2"]);
      }
    });
  }
}

const events = ["first", "second", "sweep", "invalid", "cancel", "start"] as const;
type Event = (typeof events)[number];

function sequence(seed: number) {
  let state = seed;
  return Array.from({ length: 12 }, (_, index) => {
    state = (Math.imul(1_664_525, state) + 1_013_904_223) >>> 0;
    return events[(state >>> 16) % (index < 5 ? 4 : 6)] ?? "sweep";
  });
}

async function replay(data: Awaited<ReturnType<typeof archives>>, trace: ReadonlyArray<Event>) {
  const target = await Instance.start();
  try {
    await target.setUp();
    let selected = 0;
    let state: "uploading" | "cancelled" | "done" = "uploading";
    const id = await versionedUpload(target, data[0]);
    const path = "/api/restore/" + String(id);
    const step = async (action: Event) => {
      if (action === "sweep") await cleanRestoreParts(target.core);
      else if (action === "start" || action === "cancel") {
        const answer =
          action === "start"
            ? await target.send("POST", path + "/start")
            : await target.send("DELETE", path);
        if (state === "uploading") {
          assert.equal(answer.status, action === "start" ? 202 : 204);
          if (action === "start") await restoredDone(target);
          state = action === "start" ? "done" : "cancelled";
        } else {
          assert.equal(answer.status, state === "cancelled" && action === "cancel" ? 204 : 409);
        }
      } else {
        const part = action === "first" ? 0 : 1;
        const bytes = action === "invalid" ? data[0].subarray(1) : data[part];
        const answer = await putPart(target, id, bytes);
        if (state !== "uploading") assert.equal(answer.status, 409);
        else if (action === "invalid") assert.equal(answer.status, 400);
        else {
          assert.equal(answer.status, 204);
          selected = part;
        }
      }
      const current = await restoreStatus(target);
      assert.equal(current.state, state);
      if (current.state === "uploading") assert.deepEqual(current.received, [1]);
      if (state === "done") {
        assert.equal((await target.detail(1)).note.body, selected === 0 ? "pass0" : "base1");
      }
    };
    await trace.reduce(async (previous, event) => {
      await previous;
      await step(event);
    }, Promise.resolve());
    await step("start");
    await step("sweep");
    assert.deepEqual(await listedKeys(target.core.files, "restores/"), []);
  } finally {
    await target.close();
  }
}

async function minimize(
  data: Awaited<ReturnType<typeof archives>>,
  trace: ReadonlyArray<Event>,
  length: number,
): Promise<ReadonlyArray<Event>> {
  if (length === 0) return trace;
  const shorter = trace.toSpliced(length - 1, 1);
  try {
    await replay(data, shorter);
  } catch {
    return minimize(data, shorter, length - 1);
  }
  return minimize(data, trace, length - 1);
}

const seeds = [1, 2, 4, 9, 10, 39];

it("generates consecutive accepted uploads and both terminal requests after each part", () => {
  const pairs = new Set(
    seeds.flatMap((seed) => {
      const trace = sequence(seed);
      const end = trace.findIndex((event) => event === "start" || event === "cancel");
      return trace
        .slice(0, end === -1 ? -1 : end)
        .map((event, index) => event + " " + String(trace[index + 1]));
    }),
  );
  for (const part of ["first", "second"]) {
    for (const next of [part, "start", "cancel"]) assert.ok(pairs.has(part + " " + next));
  }
});

for (const seed of seeds) {
  it(
    "retains the last accepted upload through retries, sweeps and terminal requests with seed " +
      String(seed),
    async (t) => {
      const data = await archives(await fresh(t));
      const trace = sequence(seed);
      try {
        await replay(data, trace);
      } catch (error) {
        const minimal = await minimize(data, trace, trace.length);
        throw new Error("seed " + String(seed) + " " + JSON.stringify(minimal), { cause: error });
      }
    },
  );
}

it("replaces a middle part without losing either neighbor in a multipart selection", async (t) => {
  const [zip] = await archives(await fresh(t));
  const size = Math.ceil(zip.length / 3);
  const target = await fresh(t);
  const id = await versionedUpload(target, zip, size);
  assert.equal((await putPart(target, id, zip.subarray(size, size * 2), 2)).status, 204);
  await cleanRestoreParts(target.core);
  const status = await restoreStatus(target);
  assert.ok(status.state === "uploading");
  assert.deepEqual(status.received, [1, 2, 3]);
  assert.equal((await target.send("POST", "/api/restore/" + String(id) + "/start")).status, 202);
  await restoredDone(target);
  assert.equal((await target.detail(1)).note.body, "pass0");
  await until(
    "the finished Job removes its selected parts",
    () => listedKeys(target.core.files, "restores/"),
    (keys) => keys.length === 0,
  );
});

it("selects the last of two concurrent replacements and reclaims the intermediate copy", async (t) => {
  const [a, b] = await archives(await fresh(t));
  const target = await fresh(t);
  const id = await versionedUpload(target, a);
  const { files } = target.core;
  const put = files.put.bind(files);
  const ready = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const first = t.mock.method(files, "put", async (...args: Parameters<typeof put>) => {
    first.mock.restore();
    await put(...args);
    ready.resolve();
    await release.promise;
  });
  const slow = putPart(target, id, b);
  await ready.promise;
  try {
    assert.equal((await putPart(target, id, a)).status, 204);
  } finally {
    release.resolve();
  }
  assert.equal((await slow).status, 204);
  assert.equal((await listedKeys(files, "restores/")).length, 2);
  assert.equal((await target.send("POST", "/api/restore/" + String(id) + "/start")).status, 202);
  await restoredDone(target);
  assert.equal((await target.detail(2)).note.body, "pass1");
  await cleanRestoreParts(target.core);
  assert.deepEqual(await listedKeys(files, "restores/"), []);
});
