import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { KIND_CASES, caseOf } from "./bot-kinds-cases.ts";
import type { KindCase } from "./bot-kinds-cases.ts";
import {
  answeredAs,
  botInstance,
  openJobOf,
  selectGrokBot,
  sentTask,
} from "./bot-kinds-fixtures.ts";
import { answered } from "./bot-task-http.ts";
import { jobRow, taskRow, taskRows, topicFailures } from "./bot-task-rows.ts";
import { generationOf, unreadableBotKey } from "./grok-bot-provider-fixtures.ts";
import { claimedAgain, retryAfterTimeout, unansweredClaim } from "./grok-bot-provider-walk.ts";
import type { Instance } from "./instance.ts";
import { saveProvider } from "./library-fixtures.ts";

const FIRST_RETRY_MS = 30_000;

const SECOND_RETRY_MS = 120_000;

const FAILURE_SHOWN = {
  digest: (instance: Instance, owner: number) =>
    Promise.resolve(
      instance.database.rowCount(
        "items",
        `id = ${String(owner)} and digest_failure = 'provider-down'`,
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

    it(`${kindCase.kind}: an answered third send applies at attempts 2 and costs no attempt`, async () => {
      const instance = await botInstance();

      try {
        const owner = await libraryOnBot(instance, kindCase);
        const job = await openJobOf(instance, { kind: kindCase.kind, itemId: owner, attempts: 2 });

        const sent = await answeredAs(instance, { kindCase, job });

        await executeClaimed(instance.core, sent.job);

        const done = jobRow(instance, job.id);

        assert.deepEqual([done.state, done.attempts], ["done", 2]);
        assert.equal(taskRow(instance, sent.id).state, "done");
        assert.ok(kindCase.wrote(instance, owner));
      } finally {
        await instance.close();
      }
    });
  }

  it("ends a Digest whose last send the bot answers with an error as provider-down", async () => {
    const instance = await botInstance();

    try {
      const owner = await libraryOnBot(instance, caseOf("digest"));

      const job = await openJobOf(instance, {
        kind: "digest",
        itemId: owner,
        attempts: 2,
        attemptGeneration: generationOf(instance, owner),
      });
      const sent = await sentTask(instance, job);

      assert.equal((await answered(instance, sent, { error: "The routine failed" })).status, 204);
      await executeClaimed(instance.core, sent.job);

      const gaveUp = jobRow(instance, job.id);

      assert.deepEqual([gaveUp.state, gaveUp.attempts], ["done", 3]);
      assert.deepEqual(
        [taskRow(instance, sent.id).state, taskRow(instance, sent.id).refusal],
        ["failed", "bot-error"],
      );
      assert.ok(await FAILURE_SHOWN.digest(instance, owner));
    } finally {
      await instance.close();
    }
  });

  it("closes a Digest job without spending an attempt and marks the Item failed when the selected Grok Bot key is unreadable", async () => {
    const instance = await botInstance();

    try {
      const owner = await caseOf("digest").library(instance);

      await saveProvider(instance);
      await selectGrokBot(instance);
      unreadableBotKey(instance);

      const known = taskRows(instance).length;
      const job = await openJobOf(instance, { kind: "digest", itemId: owner });

      await executeClaimed(instance.core, job);

      const done = jobRow(instance, job.id);

      assert.deepEqual([done.state, done.attempts], ["done", 0]);
      assert.equal(
        instance.database.rowCount(
          "items",
          `id = ${String(owner)} and digest_failure = 'provider-unset'`,
        ),
        1,
      );
      assert.equal(taskRows(instance).length, known);
    } finally {
      await instance.close();
    }
  });
});
