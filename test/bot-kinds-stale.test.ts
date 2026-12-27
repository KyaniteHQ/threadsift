import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { replyDroppedAfterAnswer } from "./bot-digest-drop-fixtures.ts";
import { KIND_CASES } from "./bot-kinds-cases.ts";
import { answeredAs, botInstance, openJobOf } from "./bot-kinds-fixtures.ts";
import { jobRow, taskRow } from "./bot-task-rows.ts";
import { atClock } from "./clock-fixtures.ts";
import type { Instance } from "./instance.ts";

describe("an answer whose guard moved between the send and the answer is accepted and then fails the task as stale", () => {
  for (const kindCase of KIND_CASES) {
    for (const { name, move } of kindCase.moves) {
      describe(`${kindCase.kind} after ${name}`, () => {
        let instance: Instance;

        beforeAll(async () => {
          instance = await botInstance();
        });

        afterAll(() => instance.close());

        it("writes nothing, fails the task stale and requeues the job for 30 seconds later without an attempt", async () => {
          const owner = await kindCase.library(instance);

          const job = await openJobOf(instance, { kind: kindCase.kind, itemId: owner });

          const sent = await answeredAs(instance, {
            kindCase,
            job,
            counters: { staleRequeues: 2 },
            between: (context) => {
              move(instance, context);
            },
          });

          const before = Date.now();

          await atClock(
            () => before,
            () => executeClaimed(instance.core, sent.job),
          );

          assert.equal(jobRow(instance, job.id).next_attempt_at, before + 30_000);

          const task = taskRow(instance, sent.id);
          const queued = jobRow(instance, job.id);

          assert.deepEqual([task.state, task.refusal], ["failed", "stale"]);
          assert.deepEqual(
            [queued.state, queued.attempts, queued.stale_requeues],
            ["queued", 0, 3],
          );
          assert.equal(kindCase.wrote(instance, owner), false);

          if (kindCase.kind === "digest") await replyDroppedAfterAnswer(instance);
        });
      });
    }
  }
});
