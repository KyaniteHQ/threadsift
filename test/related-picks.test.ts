import assert from "node:assert/strict";

import { is } from "drizzle-orm";
import { SQLiteSelectBase } from "drizzle-orm/sqlite-core";
import { afterEach, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { candidateDigests } from "../src/features/related/core/related-input.ts";
import { chatModel } from "./chat-model.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, pasteInOrder, saveProvider, until } from "./library-fixtures.ts";
import { lines } from "./log-fixtures.ts";
import type { Listening } from "./loopback-server.ts";
import { pairsOf, seedPair } from "./related-fixtures.ts";
import { pickJobs } from "./related-pick-tasks.ts";

const SOURCE = { title: "Quasar lattice", topic: "Stars" };
const OLD = "An earlier reason";
const LONG_ONES = 15;
const MOST = 20;
const MINUTE_MS = 60_000;

const ranks = (query: unknown) => is(query, SQLiteSelectBase) && query.toSQL().sql.includes("bm25");

const SentSchema = z.object({
  source: z.object({ id: z.number() }),
  candidates: z.array(z.object({ id: z.number() })),
});

describe("the Related Items that the model picks", () => {
  let instance: Instance;
  let model: Listening;
  let picked: ReadonlyArray<number>;
  let asked: Array<number>;
  let candidates: ReadonlyArray<number>;
  let duringCall: () => void;
  let afterRanking: () => Promise<void>;

  beforeEach(async () => {
    picked = [];
    asked = [];
    candidates = [];
    duringCall = () => {};
    afterRanking = async () => {};
    model = await chatModel(({ input }) => {
      const sent = SentSchema.safeParse(JSON.parse(input));

      if (!sent.success) return { lines: [], unchanged: true };

      asked.push(sent.data.source.id);
      candidates = sent.data.candidates.map(({ id }) => id);

      const picks = picked.map((item) => ({ item, reason: `Reason ${String(item)}` }));

      duringCall();

      return { picks };
    });
    instance = await Instance.start({
      secretKey: SECRET_KEY,
      wrapDatabase: (db) => {
        const batch = db.batch.bind(db);

        db.batch = async (queries) => {
          const rows = await batch(queries);

          if (queries.some((query) => ranks(query))) await afterRanking();

          return rows;
        };

        return db;
      },
    });
    await instance.setUp();
  });

  afterEach(async () => {
    await instance.close();
    await model.stop();
  });

  const others = (count: number) =>
    pasteInOrder(
      instance,
      Array.from({ length: count }, (_, at) => [
        `other-${String(at)}`,
        { title: `Quasar ${String(at)}`, topic: "Stars" },
      ]),
    );

  const candidatesNow = async (source: number) => {
    const found = await candidateDigests(instance.core.db, source, ["quasar"]);

    assert.ok(found !== "indexing");

    return found.map(({ id }) => id);
  };

  const pickedAgain = async (source: number) => {
    await saveProvider(instance, `${model.url}/v1`);
    instance.database.exec(
      "insert into vault_settings (id, mode, folder, next_attempt_at) values (1, 'folder', '/vault', 9000000000000)",
    );
    await paste(instance, "source", SOURCE);
    await until(
      "the pick is done",
      () => pickJobs(instance, source),
      (jobs) => jobs.length > 0 && jobs.every(({ state }) => state === "done"),
    );
  };

  const logged = async () => (await lines(instance)).filter((line) => line.startsWith("related"));

  it("replace the old ones in the order of the answer, up to 5, and write one Log entry with their number", async () => {
    const source = await paste(instance, "source", SOURCE);
    const [old = 0, ...rest] = await others(6);

    seedPair(instance, source, old, 0, OLD);
    picked = rest.toReversed();
    await pickedAgain(source);

    assert.deepEqual(
      pairsOf(instance, source),
      picked.map((id, position) => ({
        item_id: source,
        related_id: id,
        position,
        reason: `Reason ${String(id)}`,
      })),
    );
    assert.deepEqual(await logged(), [`related | ${SOURCE.title} | 5 picks`]);
  });

  it("queue the Vault note of the Item only when they differ from the old ones", async () => {
    const source = await paste(instance, "source", SOURCE);
    const [old = 0, next = 0] = await others(2);

    seedPair(instance, source, old, 0, `Reason ${String(old)}`);
    picked = [old];
    await pickedAgain(source);

    const queuedBy = async (picks: ReadonlyArray<number>) => {
      picked = picks;
      instance.database.exec("delete from mirror_notes");
      instance.database.exec(
        "update jobs set state = 'queued', next_attempt_at = 0, single_call = null where kind = 'related_pick' and item_id = ?",
        source,
      );
      instance.database.exec("delete from ai_tasks where kind = 'related_pick'");
      instance.core.jobs.wake();
      await until(
        "the pick is done again",
        () => pickJobs(instance, source),
        (jobs) => jobs.every(({ state }) => state === "done"),
      );

      return instance.database.rowCount(
        "mirror_notes",
        "kind = 'item' and subject_key = ?",
        source,
      );
    };

    assert.equal(await queuedBy([old]), 0);
    assert.equal(await queuedBy([next]), 1);
  });

  it("are asked for again when a candidate got another Digest while the model answered", async () => {
    const source = await paste(instance, "source", SOURCE);
    const [first = 0, second = 0] = await others(2);

    picked = [first];
    duringCall = () => {
      instance.database.exec("update digests set id = 7000 where item_id = ?", first);
      picked = [second];
      duringCall = () => {};
    };
    await pickedAgain(source);

    assert.deepEqual(asked, [source, source]);
    assert.deepEqual(
      pairsOf(instance, source).map(({ related_id: id }) => id),
      [second],
    );
  });

  it("are asked for again when a candidate got a Digest that fits worse just after it was ranked, and then hold the Item it had kept out", async () => {
    const source = await paste(instance, "source", SOURCE);
    const all = await others(MOST + 1);
    let left = 0;

    afterRanking = async () => {
      afterRanking = async () => {};
      [left = 0] = await candidatesNow(source);
      instance.database.exec(
        "update digests set id = 7000, title = 'Pulsar' where item_id = ?",
        left,
      );
      instance.database.exec("update items set topic_id = null where id = ?", left);
      instance.database.exec("delete from search_parts where item_id = ?", left);
    };
    await pickedAgain(source);

    assert.ok(all.includes(left));
    assert.deepEqual(new Set(candidates), new Set(all.filter((id) => id !== left)));
  });

  it("can be a candidate with a short Summary behind longer ones that fill the question", async () => {
    const source = await paste(instance, "source", SOURCE);
    const short = await paste(instance, "short", { title: "Nearby", topic: "Stars" });
    const long = await pasteInOrder(
      instance,
      Array.from({ length: LONG_ONES }, (_, at) => [
        `long-${String(at)}`,
        { title: `Quasar ${String(at)}`, topic: "Stars", summary: "word ".repeat(239).trim() },
      ]),
    );

    await pickedAgain(source);

    assert.equal(candidates.at(-1), short);
    assert.ok(candidates.length > 1 && candidates.length < long.length);
  });

  it("are none when the model picks none, and then the old ones go without a Log entry", async () => {
    const source = await paste(instance, "source", SOURCE);
    const [old = 0] = await others(1);

    seedPair(instance, source, old, 0, OLD);
    await pickedAgain(source);

    assert.ok(asked.includes(source));
    assert.deepEqual(pairsOf(instance, source), []);
    assert.deepEqual(await logged(), []);
  });

  it("are none when no other Item has a Digest, and the model is not asked", async () => {
    const source = await paste(instance, "source", SOURCE);
    const undigested = await paste(instance, "undigested", { title: "-", noDigest: true });

    seedPair(instance, source, undigested, 0, OLD);
    instance.database.exec("update items set topic_id = null where id = ?", undigested);
    await pickedAgain(source);

    assert.ok(!asked.includes(source));
    assert.deepEqual(pairsOf(instance, source), []);
  });

  it("wait one minute while the search is still indexing, which counts as no attempt", async () => {
    const source = await paste(instance, "source", SOURCE);

    const beside = await paste(instance, "beside", { title: "-", noDigest: true });

    await saveProvider(instance, `${model.url}/v1`);
    instance.database.exec(
      "insert into search_parts (item_id, kind, body) values (?, 'note', 'Not indexed yet.')",
      beside,
    );

    const before = Date.now();

    await paste(instance, "source", SOURCE);

    const wait = () =>
      instance.database.count(
        "select coalesce(max(next_attempt_at), 0) as n from jobs where kind = 'related_pick' and state = 'queued' and item_id = ?",
        source,
      );
    const next = await until("the pick waits", wait, (at) => at > before + MINUTE_MS / 2);

    assert.ok(next >= before + MINUTE_MS && next <= Date.now() + MINUTE_MS);
    assert.deepEqual(
      pickJobs(instance, source).map(({ attempts }) => attempts),
      [0],
    );
    assert.deepEqual(asked, []);
  });
});
