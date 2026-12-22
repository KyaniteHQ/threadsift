import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { z } from "zod";

import { DIGEST_ANSWER } from "./bot-kinds-cases.ts";
import {
  applyBotResult,
  botInstance,
  openJobOf,
  sentInputOf,
  sentTask,
} from "./bot-kinds-fixtures.ts";
import { downloadedZip, readyExport } from "./export-restore-fixtures.ts";
import type { Instance } from "./instance.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { xClient } from "./x-thread-client.ts";
import { SECOND_FACT, SQLITE_FACT, reply, thread } from "./x-thread-fixtures.ts";
import { HOLD_LIBRARY, RELEASE_LIBRARY } from "./x-withdraw-fixtures.ts";

const WORDS = "zanzibar quokka marmalade ledger";
const GONE = 1_000_000_000_000_000_832n;
const UNSENT_GONE = 1_000_000_000_000_000_842n;
const AWAITED_GONE = 1_000_000_000_000_000_852n;
const ANSWERED_GONE = 1_000_000_000_000_000_862n;

const TaskSchema = z.object({ id: z.number(), inputs: z.string() });

const answers = (gone: bigint) => ({ ...DIGEST_ANSWER, keptComments: [String(gone + 2n)] });

async function saved(instance: Instance, gone: bigint, role: "follow-up" | "comment") {
  const post = String(gone - 3n);
  const author = { author: "someone" };
  const { id } = await xClient(instance).saved({
    url: `https://x.com/someone/status/${post}`,
    content: JSON.stringify(
      thread(
        [
          ...(role === "comment" ? [reply(gone - 1n, post, author)] : []),
          reply(gone, post, { ...author, text: `${WORDS}. ${SQLITE_FACT}` }),
          reply(gone + 1n, gone, {
            author: "carol",
            text: `${SECOND_FACT} It answers "id":"${String(gone)}".`,
          }),
          reply(gone + 2n, post, { author: "dave" }),
        ],
        { id: post },
      ),
    ),
  });

  return id;
}

const digestSent = async (instance: Instance, itemId: number) =>
  sentTask(instance, await openJobOf(instance, { kind: "digest", itemId }));

async function digestSentWithout(instance: Instance, gone: bigint) {
  const id = await saved(instance, gone, "comment");

  instance.database.exec("update thread_comments set eligible = 0 where id = ?", String(gone));

  return digestSent(instance, id);
}

const holdsWords = async (instance: Instance, exportId: number): Promise<boolean> =>
  Buffer.from(await downloadedZip(instance, exportId)).includes(WORDS);

describe("the Daily check drops a reply that is not a Kept comment", () => {
  it("fails the Export that holds the reply and empties the input of every Digest task that held it, also as the author's follow-up, still unanswered or ended by an older build that kept its input, and leaves the Digest and the open task that was not sent it", async (t) => {
    const instance = await botInstance();
    const { database } = instance;

    t.after(() => instance.close());

    const item = await saved(instance, GONE, "follow-up");
    const asFollowUp = await digestSent(instance, item);

    assert.equal(await saved(instance, GONE, "comment"), item);

    const asComment = await digestSent(instance, item);

    await applyBotResult(instance, asComment, answers(GONE));
    database.exec("update ai_tasks set item_id = null where id = ?", asComment.id);

    const answered = await digestSentWithout(instance, ANSWERED_GONE);

    await applyBotResult(instance, answered, answers(ANSWERED_GONE));

    const notSent = await digestSentWithout(instance, UNSENT_GONE);
    const awaited = await saved(instance, AWAITED_GONE, "comment");
    const unanswered = await digestSent(instance, awaited);
    const taskRows = () =>
      database.rows(
        TaskSchema,
        "select id, inputs from ai_tasks where kind = 'digest' order by id",
      );
    const kept = () => [
      database.rows(
        z.looseObject({}),
        "select id, item_id, state, result, refusal, context, deadline from ai_tasks where kind = 'digest' order by id",
      ),
      database.rows(z.looseObject({}), "select * from digests order by id"),
      database.rows(z.looseObject({}), "select id, generation, topic_id from items order by id"),
      database.rows(
        z.looseObject({}),
        "select id, kept from thread_comments where kept = 1 order by id",
      ),
      database.rowCount("jobs", "state in ('queued', 'running') and kind in ('digest', 'fetch')"),
    ];
    const drop = () =>
      appliedUnderLease(
        instance,
        [GONE, ANSWERED_GONE, UNSENT_GONE, AWAITED_GONE].map((id) => ({
          id: String(id),
          action: "delete",
        })),
        Date.now(),
      );

    for (const { id } of [asComment, answered]) {
      assert.equal(sentInputOf(instance, id), "");
      database.exec(
        "update ai_tasks set inputs = (select text from sent_texts where task_id = id) where id = ?",
        id,
      );
    }

    const exported = await readyExport(instance);
    const tasks = taskRows();
    const library = kept();

    assert.deepEqual(
      tasks.map(({ id, inputs }) => [
        id,
        inputs.includes(WORDS),
        inputs.includes(`"id":"${String(GONE)}"`),
      ]),
      [
        [asFollowUp.id, true, false],
        [asComment.id, true, true],
        [answered.id, false, false],
        [notSent.id, false, false],
        [unanswered.id, true, false],
      ],
    );
    assert.match(
      tasks.at(-2)?.inputs ?? "",
      new RegExp(`"parentId":"${String(UNSENT_GONE)}"`, "u"),
    );
    assert.match(tasks.at(-1)?.inputs ?? "", new RegExp(`"id":"${String(AWAITED_GONE)}"`, "u"));
    assert.equal(await holdsWords(instance, exported.id), true);

    database.exec(HOLD_LIBRARY);
    assert.equal((await drop()).kind, "held");
    assert.deepEqual(taskRows(), tasks);
    database.exec(RELEASE_LIBRARY);
    assert.equal(await holdsWords(instance, exported.id), true);

    assert.deepEqual(await drop(), { kind: "applied", removed: 4, refreshed: 0 });

    assert.equal(
      database.rowCount(
        "exports",
        "id = ? and state = 'failed' and failure = 'x-post-removed'",
        exported.id,
      ),
      1,
    );
    assert.equal((await instance.request(`/api/export/${String(exported.id)}/download`)).ok, false);
    assert.deepEqual(
      taskRows().map(({ inputs }) => inputs),
      ["", "", "", tasks.at(-2)?.inputs, ""],
    );
    assert.deepEqual(kept(), library);
    assert.equal(await holdsWords(instance, (await readyExport(instance)).id), false);

    await applyBotResult(instance, notSent, answers(UNSENT_GONE));
    assert.equal(database.rowCount("digests", "task_id = ?", notSent.id), 1);

    await applyBotResult(instance, unanswered, answers(AWAITED_GONE));
    assert.equal(database.rowCount("digests", "item_id = ?", awaited), 0);
  });
});
