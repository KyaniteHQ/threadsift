import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { KIND_CASES } from "./bot-kinds-cases.ts";
import type { KindCase } from "./bot-kinds-cases.ts";
import { botInstance, openJobOf, selectGrokBot } from "./bot-kinds-fixtures.ts";
import { GROK_BOT_IN_FLIGHT, openJob, relatedLibrary } from "./bot-task-fixtures.ts";
import { answered } from "./bot-task-http.ts";
import { jobRow, taskRow, topicFailures } from "./bot-task-rows.ts";
import { generationOf, occupyBot } from "./grok-bot-provider-fixtures.ts";
import { claimedAgain, retryAfterTimeout, unansweredClaim } from "./grok-bot-provider-walk.ts";
import type { Instance } from "./instance.ts";

const FIRST_RETRY_MS = 30_000;

const SECOND_RETRY_MS = 120_000;

const FAILURE_SHOWN = {
  digest: (instance: Instance, owner: number) =>
    Promise.resolve(
      instance.database.rowCount(
        "items",
        `id = ${String(owner)} and digest_marker = 'provider-down'`,
      ) === 1,
    ),
  topic_overview: (instance: Instance) =>
    Promise.resolve(topicFailures(instance).some(({ failure }) => failure === "gave-up")),
  proposals: (instance: Instance) => Promise.resolve(instance.database.rowCount("proposals") === 0),
  topic_proposals: (instance: Instance) =>
    Promise.resolve(instance.database.rowCount("proposals") === 0),
  disagreement_proposals: (instance: Instance) =>
    Promise.resolve(instance.database.rowCount("proposals") === 0),
} as const satisfies Readonly<
  Record<KindCase["kind"], (instance: Instance, owner: number) => Promise<boolean>>
>;

async function libraryOnBot(instance: Instance, kindCase: KindCase): Promise<number> {
  const owner = await kindCase.library(instance);
  await selectGrokBot(instance);

  return owner;
}

it("asks again a minute later while the bot holds as many tasks as it may", async (t) => {
  const instance = await botInstance();

  t.onTestFinished(() => instance.close());

  const { source } = await relatedLibrary(instance);

  await selectGrokBot(instance);
  occupyBot(instance, GROK_BOT_IN_FLIGHT);

  const job = await openJob(instance, source);
  const before = Date.now();

  await executeClaimed(instance.core, job);

  const { state, attempts, next_attempt_at: due } = jobRow(instance, job.id);

  assert.deepEqual([state, attempts], ["queued", 0]);
  assert.ok(due >= before + MINUTE_MS && due <= Date.now() + MINUTE_MS);
});

describe("with Grok Bot saved as the Provider the production runner counts a kind's attempts as the lifecycle says", () => {
  for (const kindCase of KIND_CASES) {
    it(`${kindCase.kind}: one job goes through three unanswered claims, 30 s then 2 minutes apart, and gives up with the kind's failure`, async () => {
      const instance = await botInstance();

      try {
        const owner = await libraryOnBot(instance, kindCase);

        const job = await openJobOf(instance, {
          kind: kindCase.kind,
          itemId: owner,
          attemptGeneration: generationOf(instance, owner),
        });

        const first = await unansweredClaim(instance, job);

        assert.equal(taskRow(instance, first.id).attempts, 1);
        assert.deepEqual(await retryAfterTimeout(instance, first.job), {
          state: "queued",
          attempts: 1,
          delay: FIRST_RETRY_MS,
        });
        assert.equal(taskRow(instance, first.id).refusal, "timeout");

        const secondClaim = await claimedAgain(instance, job);
        const second = await unansweredClaim(instance, secondClaim);

        assert.equal(taskRow(instance, second.id).attempts, 2);
        assert.deepEqual(await retryAfterTimeout(instance, second.job), {
          state: "queued",
          attempts: 2,
          delay: SECOND_RETRY_MS,
        });
        assert.equal(taskRow(instance, second.id).refusal, "timeout");

        const thirdClaim = await claimedAgain(instance, job);
        const third = await unansweredClaim(instance, thirdClaim);

        assert.equal(taskRow(instance, third.id).attempts, 3);
        await executeClaimed(instance.core, third.job);

        const gaveUp = jobRow(instance, job.id);

        assert.deepEqual([gaveUp.state, gaveUp.attempts], ["done", 3]);
        assert.equal(taskRow(instance, third.id).state, "failed");
        assert.ok(await FAILURE_SHOWN[kindCase.kind](instance, owner));
        assert.equal(
          (await answered(instance, third, { result: kindCase.fits(third.context) })).status,
          409,
        );
      } finally {
        await instance.close();
      }
    });
  }
});
