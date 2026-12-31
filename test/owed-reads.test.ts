import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { DAY_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import { WaitingLinksSchema } from "../src/core/contract/waiting-contract.ts";
import { sealedSecrets } from "../src/core/kernel/sealed-secret.ts";
import { digestInstructions } from "../src/features/digest/core/digest-instructions.ts";
import { utcDayOf } from "../src/features/x/core/x-api-spend.ts";
import { fakeAnswer, fakeFailure } from "../tools/sample-instance/fake-claude.ts";
import { chooseGrokBot, saveBot } from "./bot-task-fixtures.ts";
import { atClock } from "./clock-fixtures.ts";
import { fakeModel } from "./fake-model.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { jobLoopIdle, paste, saveProvider, tickedAt } from "./library-fixtures.ts";
import { listening } from "./loopback-server.ts";
import type { Listening } from "./loopback-server.ts";
import { pastedThread } from "./reader-thread-fixtures.ts";
import { absent, lookup, post, searchPage } from "./x-api-fixtures.ts";

const NoteSchema = z.object({ note: z.string().nullable() });

const STATUS = 1_900_000_000_000_000_200n;

const REJECTED = () => Response.json({ title: "Unauthorized" }, { status: 401 });

const troubleOf = async (instance: Instance) =>
  (await instance.read("GET", "/api/waiting-links", WaitingLinksSchema)).services;

const READ = (id: string) => Response.json(lookup(post({ id, conversationId: id })));

describe("the reads that a broken service owes", () => {
  let instance: Instance;
  let server: Listening;
  let asked: Array<string>;
  let answers: (id: string) => Response;
  let now: number;

  beforeEach(async () => {
    asked = [];
    answers = REJECTED;
    now = Date.now();
    server = await listening((request) => {
      const { pathname } = new URL(request.url);
      const id = pathname.split("/").at(-1) ?? "";

      if (!/^\d+$/u.test(id)) return Response.json(searchPage([]));

      asked.push(id);

      return answers(id);
    });
  });

  afterEach(async () => {
    await instance.close();
    await server.stop();
  });

  const started = async (xApiOrigin = server.url) => {
    instance = await Instance.start({ secretKey: SECRET_KEY, xApiOrigin });
    await instance.setUp();
  };

  const tokenSaved = async () => {
    const { status } = await instance.send("PUT", "/api/settings/x-api", { token: "synthetic" });

    assert.equal(status, 200);
  };

  const readerChosen = async (reader: string) => {
    assert.equal((await instance.send("PUT", "/api/settings/x", { reader })).status, 200);
  };

  const owing = (...notes: ReadonlyArray<string | null>) => {
    for (const [at, note] of notes.entries()) {
      const link = `https://x.com/i/status/${String(STATUS + BigInt(at))}`;

      instance.database.exec(
        "insert into items (source, kind, normalized_url, original_url, saved_at, fetch_result, x_note) values ('x', 'x-post', ?, ?, 1, 'not-requested', ?)",
        link,
        link,
        note,
      );
    }
  };

  const minute = async (later = MINUTE_MS) => {
    now += later;
    await tickedAt(instance, now);
  };

  const notes = () =>
    instance.database
      .rows(NoteSchema, "select x_note as note from items order by id")
      .map(({ note }) => note);

  const texts = () => instance.database.rowCount("items", "post_text is not null");

  it("are asked for by one link a day while the service stays broken, and all together once it answers", async () => {
    await started();
    await tokenSaved();
    owing("api-key-rejected", "bot-failed", "api-unreachable");

    for (const day of [1, 2]) {
      await minute(DAY_MS);
      await minute();
      await minute();
      assert.equal(asked.length, day);
    }

    answers = READ;
    await minute(DAY_MS);
    assert.deepEqual([asked.length, texts()], [3, 1]);
    await minute();
    assert.deepEqual([asked.length, texts(), notes()], [5, 3, [null, null, null]]);
    await minute(DAY_MS);
    assert.equal(asked.length, 5);
  });

  it("show as one line per service that is set up, with how many links wait", async () => {
    await started();
    owing(
      "bot-timed-out",
      "api-key-rejected",
      "api-key-rejected",
      "api-unreachable",
      "api-refused",
    );
    assert.deepEqual(await troubleOf(instance), []);

    await tokenSaved();
    assert.deepEqual(await troubleOf(instance), [
      { service: "x-api", cause: "api-key-rejected", waiting: 4 },
    ]);

    answers = READ;
    await minute();
    await minute();
    assert.deepEqual(await troubleOf(instance), []);
  });

  it("come with a warning when the X API credit lasts two weeks or less, by a fresh balance and real spend", async () => {
    await started();
    await tokenSaved();

    const balance = (micros: number, startedAt: number) => {
      instance.database.exec(
        "insert or replace into x_checks (id, trigger, run, state, job_name, started_at, touched_at, ended_at, slice, ids, looked, removed, refreshed, attempts, reserved_micros, balance_micros) values (1, 'schedule', 'run', 'done', 'job', ?, ?, ?, 'all', 0, 0, 0, 0, 0, 0, ?)",
        startedAt,
        startedAt,
        startedAt,
        micros,
      );
    };

    balance(3_000_000, Date.now());
    assert.deepEqual(await troubleOf(instance), []);

    balance(0, Date.now());
    assert.deepEqual(await troubleOf(instance), [{ service: "x-credit", days: 0 }]);

    instance.database.exec(
      "insert into x_api_spend (day, micros, check_micros) values (?, 5000000, 2000000)",
      utcDayOf(Date.now()),
    );
    balance(3_000_000, Date.now());
    assert.deepEqual(await troubleOf(instance), [{ service: "x-credit", days: 3 }]);

    balance(14_900_000, Date.now());
    assert.deepEqual(await troubleOf(instance), []);

    balance(3_000_000, Date.now() - 3 * DAY_MS);
    assert.deepEqual(await troubleOf(instance), []);

    balance(3_000_000, Date.now());
    await tokenSaved();
    assert.deepEqual(await troubleOf(instance), []);
  });

  it.each([
    [
      "an answer that refuses for a reason nobody knows",
      () => Response.json({ title: "Forbidden", type: "about:blank" }, { status: 403 }),
    ],
    ["an answer that nobody can read", () => new Response("<html>oops</html>")],
    [
      "an answer that the post is gone",
      (id: string) => Response.json(absent(id, "resource-not-found")),
    ],
    ["a paid request that X answers with a fault", () => new Response(null, { status: 503 })],
  ])("stay with one request a day after %s, because no post was read", async (_, answer) => {
    await started();
    await tokenSaved();
    owing("bot-timed-out", "bot-timed-out", "bot-timed-out");
    answers = answer;
    await minute();
    await minute();
    await minute();
    assert.equal(asked.length, 1);
  });

  it("all start after a paste of another link was read, because the service works again", async () => {
    await started();
    await tokenSaved();
    owing("api-key-rejected", "api-key-rejected", "api-key-rejected");
    await minute();
    assert.equal(asked.length, 1);

    answers = READ;

    const url = `https://x.com/reader_one/status/${String(STATUS + 9n)}`;

    await atClock(
      () => now,
      async () => {
        assert.equal((await instance.send("POST", "/api/v1/items", { url })).status, 201);
        await jobLoopIdle(instance);
      },
    );
    await minute();
    assert.deepEqual([asked.length, texts()], [5, 4]);
  });

  it("start when a reader is saved, and never hold a read that X may have charged for or refused for good", async () => {
    await started();
    owing(null, "bot-not-set-up", "api-refused", "api-not-repeated", "api-unreachable");
    instance.database.exec(
      "insert into x_api_item_spend (item_id, day, micros) values (5, '2026-01-01', 5000)",
    );
    await minute();
    assert.deepEqual(asked, []);

    answers = READ;
    await tokenSaved();
    await readerChosen("grok-bot");
    await minute();
    assert.deepEqual([asked, notes().slice(0, 2)], [[], [null, "bot-not-set-up"]]);

    await readerChosen("auto");
    await minute();
    await minute();
    assert.deepEqual(new Set(asked), new Set([String(STATUS), String(STATUS + 1n)]));
    assert.deepEqual(notes(), [null, null, "api-refused", "api-not-repeated", "api-unreachable"]);
  });

  it("start within minutes once the saved key of the reader can be opened again", async () => {
    await started();
    await tokenSaved();
    owing(null, null, null);
    answers = READ;

    const { secrets } = instance.core;

    Object.assign(instance.core, { secrets: await sealedSecrets("1".repeat(64)) });
    await minute();
    await minute();
    assert.deepEqual([asked.length, notes()], [0, [null, null, null]]);

    Object.assign(instance.core, { secrets });
    await minute();
    await minute();
    assert.deepEqual([asked.length, texts()], [3, 3]);
  });

  it("all start in the first minute after the key opens, when one was read just before it stopped to open", async () => {
    await started();
    await tokenSaved();
    owing(null, null, null);
    answers = READ;
    await minute();
    assert.equal(asked.length, 1);

    const { secrets } = instance.core;

    Object.assign(instance.core, { secrets: await sealedSecrets("1".repeat(64)) });
    await minute();
    await minute();
    assert.equal(asked.length, 1);

    Object.assign(instance.core, { secrets });
    await minute();
    assert.deepEqual([asked.length, texts()], [3, 3]);
  });

  it("include a request that never left, on the next day and after the token is saved again", async () => {
    const closed = await listening(() => new Response());

    await closed.stop();
    await started(closed.url);
    await tokenSaved();

    const again = [
      () => minute(DAY_MS),
      async () => {
        await tokenSaved();
        await minute();
      },
    ];

    for (const [at, run] of again.entries()) {
      const url = `https://x.com/reader_one/status/${String(STATUS + BigInt(at))}`;

      Object.assign(instance.core.config, { xApiOrigin: closed.url });
      await minute();
      assert.equal((await instance.send("POST", "/api/v1/items", { url })).status, 201);
      await jobLoopIdle(instance);
      assert.equal(notes().at(-1), "api-unreachable");

      answers = READ;
      Object.assign(instance.core.config, { xApiOrigin: server.url });
      await run();
      assert.deepEqual([notes().at(-1), texts()], [null, at + 1]);
    }
  });
});

it("asks a broken Provider for one Digest a day and one after each save, and for the others once it answers", async (t) => {
  let asked = 0;
  let down = true;
  const model = await fakeModel((prompt) => {
    if (prompt.startsWith(digestInstructions("en"))) asked += 1;

    return down
      ? fakeFailure(401)
      : fakeAnswer({
          title: "Written",
          topic: "Links",
          tags: [],
          language: "en",
          keyPoints: ["A point."],
          fromComments: [],
        });
  });
  const instance = await Instance.start({ fakeAiAddress: model.url });

  t.onTestFinished(async () => {
    await instance.close();
    await model.stop();
  });
  await instance.setUp();

  for (const slug of ["one", "two", "three"]) {
    await paste(instance, slug, { title: slug, noDigest: true });
  }

  await saveProvider(instance);
  await jobLoopIdle(instance);

  const failed = () => instance.database.rowCount("items", "digest_marker = 'key-refused'");
  let now = Date.now();
  const minute = async (later = MINUTE_MS) => {
    now += later;
    await tickedAt(instance, now);
  };

  assert.equal(failed(), 3);
  assert.deepEqual(await troubleOf(instance), [
    { service: "provider", cause: "key-refused", waiting: 3 },
  ]);
  asked = 0;
  await minute(DAY_MS);
  await minute();
  assert.deepEqual([asked, failed()], [1, 3]);
  await atClock(
    () => now,
    () => paste(instance, "supplied", { title: "Written by an agent" }),
  );
  await minute();
  assert.deepEqual([asked, failed(), instance.database.rowCount("digests")], [1, 3, 1]);
  await saveProvider(instance);
  await minute();
  await minute();
  assert.deepEqual([asked, failed()], [2, 3]);
  down = false;
  await saveProvider(instance);
  await minute();
  assert.equal(failed(), 2);
  await minute();
  assert.deepEqual([failed(), instance.database.rowCount("digests")], [0, 4]);
});

it("asks Grok Bot within a minute for a Digest that failed while the key of the bot could not be opened", async (t) => {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  t.onTestFinished(() => instance.close());
  await instance.setUp();
  await saveBot(instance);
  assert.equal((await chooseGrokBot(instance)).status, 200);

  const { secrets } = instance.core;
  const tasks = () => instance.database.rowCount("ai_tasks", "executor = 'grok-bot'");

  Object.assign(instance.core, { secrets: await sealedSecrets("1".repeat(64)) });
  await instance.settledItem(await pastedThread(instance, String(STATUS)));
  await jobLoopIdle(instance);
  assert.equal(instance.database.rowCount("items", "digest_marker = 'provider-unset'"), 1);

  const now = Date.now();

  await tickedAt(instance, now + MINUTE_MS);
  assert.equal(tasks(), 0);

  Object.assign(instance.core, { secrets });
  await tickedAt(instance, now + 2 * MINUTE_MS);
  assert.ok(tasks() > 0);
});
