import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { readOf } from "./ai-task-read-http.ts";
import { caseOf } from "./bot-kinds-cases.ts";
import { answeredAs, botInstance, openJobOf, taskRow } from "./bot-kinds-fixtures.ts";
import { retryAfterTimeout, unansweredClaim } from "./grok-bot-provider-walk.ts";
import type { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";

describe("a Grok Bot merge task that has ended", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await botInstance();
  });

  afterAll(() => instance.close());

  it("keeps no names, whether it was answered or timed out, and reads as closed", async () => {
    const itemId = await caseOf("proposals").library(instance);
    const job = await openJobOf(instance, { kind: "proposals", itemId });
    const applied = await answeredAs(instance, { kindCase: caseOf("proposals"), job });

    await executeClaimed(instance.core, applied.job);
    await paste(instance, "games", { title: "E", topic: "Games" });
    await paste(instance, "game", { title: "F", topic: "Game" });

    const topics = await openJobOf(instance, { kind: "topic_proposals", itemId });
    const unanswered = await unansweredClaim(instance, topics);

    await retryAfterTimeout(instance, unanswered.job);

    const ended = [applied, unanswered].map(({ id }) => taskRow(instance, id));

    assert.deepEqual(
      ended.map(({ state, context }) => [state, context]),
      [
        ["done", null],
        ["failed", null],
      ],
    );
    assert.match(ended[0]?.result ?? "", /"newestId":\d+/u);
    assert.equal((await readOf(instance, applied.id, applied.token)).status, 409);
  });
});
