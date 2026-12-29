import assert from "node:assert/strict";

import { it } from "vitest";
import { z } from "zod";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import {
  DIGEST_ANSWER,
  THREAD_ANSWER,
  answeredAs,
  digestCount,
  undigestedThread,
} from "./bot-kinds-fixtures.ts";
import { botInstance, openJobOfKind } from "./bot-task-fixtures.ts";
import { jobRow, libraryDump, taskRow } from "./bot-task-rows.ts";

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
    answer: { ...DIGEST_ANSWER, keptComments: ["t1_c1", "t1_unsent"] },
    job,
    between: () => {
      instance.database.exec(
        "insert into thread_comments (item_id, source, generation, position, id, parent_id, depth, kind, author, body, eligible, by_author, kept) select item_id, source, generation, position + 1, 'unsent', parent_id, depth, kind, author, body, eligible, 0, 0 from thread_comments where item_id = ? and id = 'c1'",
        owner,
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
      { id: "c1", kept: 1 },
      { id: "unsent", kept: 0 },
    ],
  );
});
