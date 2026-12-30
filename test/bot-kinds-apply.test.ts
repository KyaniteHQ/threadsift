import assert from "node:assert/strict";

import { it } from "vitest";
import { z } from "zod";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { digestWithdrawn } from "../src/core/digest-state/digest-withdraw.ts";
import { commit } from "../src/core/library-hold/change.ts";
import { ownerOf, startBotTask } from "../src/features/ai/core/bot-task-start.ts";
import { tidyKind } from "../src/features/catalog/core/tidy-kind.ts";
import { readTask } from "./ai-task-read-http.ts";
import {
  DIGEST_ANSWER,
  THREAD_ANSWER,
  answeredAs,
  applyBotResult,
  digestCount,
  sentTask,
  undigestedThread,
} from "./bot-kinds-fixtures.ts";
import { botInstance, openJobOfKind, selectGrokBot } from "./bot-task-fixtures.ts";
import { jobRow, libraryDump, taskRow } from "./bot-task-rows.ts";
import { SAVED_REPLY, paste } from "./library-fixtures.ts";

const UNSENT = "1000000000000003002";

it("sends a Tidying to the bot under the name its installed skill knows, and applies the answer", async (t) => {
  const instance = await botInstance();

  t.onTestFinished(() => instance.close());

  const first = await paste(instance, "first", { title: "One", topic: "Rust" });
  const second = await paste(instance, "second", { title: "Two", topic: "Rust" });
  const job = await openJobOfKind(instance, { kind: "tidy", itemId: first });
  const sent = await sentTask(instance, job);
  const { read } = await readTask(instance, sent);

  assert.equal(read.kind, "proposals");

  const { topics } = z
    .object({ topics: z.array(z.object({ id: z.number() })) })
    .parse(JSON.parse(read.input));

  await applyBotResult(instance, sent, {
    topics: [{ from: topics.map(({ id }) => id), to: "Programming" }],
    moves: [],
    tags: [],
  });
  assert.deepEqual(
    [(await instance.detail(first)).digestTopic, (await instance.detail(second)).digestTopic],
    ["Programming", "Programming"],
  );
  assert.equal(taskRow(instance, sent.id).context, null);
});

it("starts no bot task with the title of a Digest that was withdrawn after it was read", async (t) => {
  const instance = await botInstance();

  t.onTestFinished(() => instance.close());

  await selectGrokBot(instance);

  const { core } = instance;
  const first = await paste(instance, "first", { title: "One", topic: "Rust" });
  const second = await paste(instance, "second", { title: "Two", topic: "Rust" });
  const job = await openJobOfKind(instance, { kind: "tidy", itemId: first });
  const read = await tidyKind.prepare(core, job);

  assert.equal(read.kind, "ask");
  await commit(core.db, { withdrawn: digestWithdrawn(core.db, second) });
  assert.equal((await startBotTask(core, ownerOf(job), read.start)).kind, "lease-lost");

  const again = await tidyKind.prepare(core, job);

  assert.equal(again.kind, "ask");
  assert.equal((await startBotTask(core, ownerOf(job), again.start)).kind, "started");
});

it("applies an answered bot Digest task once: it completes the task, closes the job, and a second run of that job writes nothing", async (t) => {
  const instance = await botInstance();

  t.onTestFinished(() => instance.close());

  const owner = await undigestedThread(instance);
  const job = await openJobOfKind(instance, { kind: "digest", itemId: owner });
  const sent = await answeredAs(instance, { answer: THREAD_ANSWER, job });

  await executeClaimed(instance.core, sent.job);

  assert.equal(taskRow(instance, sent.id).state, "done");
  assert.equal(jobRow(instance, job.id).state, "done");
  assert.equal(digestCount(instance, owner), 1);

  const written = libraryDump(instance, job.id);

  await executeClaimed(instance.core, sent.job);

  assert.equal(libraryDump(instance, job.id), written);
});

it("keeps no comment that the bot did not get, although the thread holds it", async (t) => {
  const instance = await botInstance();

  t.onTestFinished(() => instance.close());

  const owner = await undigestedThread(instance);
  const job = await openJobOfKind(instance, { kind: "digest", itemId: owner });
  const sent = await answeredAs(instance, {
    answer: {
      ...DIGEST_ANSWER,
      fromComments: [SAVED_REPLY, UNSENT].map((comment) => ({ comment, text: "The trick." })),
    },
    job,
    between: () => {
      instance.database.exec(
        "insert into thread_comments (item_id, source, generation, position, id, parent_id, depth, kind, author, body, eligible, by_author, kept) select item_id, source, generation, position + 1, ?, parent_id, depth, kind, author, body, eligible, 0, 0 from thread_comments where item_id = ? and id = ?",
        UNSENT,
        owner,
        SAVED_REPLY,
      );
    },
  });

  await executeClaimed(instance.core, sent.job);

  assert.deepEqual(
    instance.database.rows(
      z.object({ id: z.string(), kept: z.number() }),
      "select id, kept from thread_comments where item_id = ? order by position",
      owner,
    ),
    [
      { id: SAVED_REPLY, kept: 1 },
      { id: UNSENT, kept: 0 },
    ],
  );
});
