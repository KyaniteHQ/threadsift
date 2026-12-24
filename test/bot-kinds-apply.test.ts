import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { KIND_CASES } from "./bot-kinds-cases.ts";
import { answeredAs, botInstance, openJobOf } from "./bot-kinds-fixtures.ts";
import { jobRow, libraryDump, taskRow } from "./bot-task-rows.ts";
import type { Instance } from "./instance.ts";

describe("an answered bot task of each kind applies once, and a run of the finished job writes nothing", () => {
  for (const kindCase of KIND_CASES) {
    describe(kindCase.kind, () => {
      let instance: Instance;

      beforeAll(async () => {
        instance = await botInstance();
      });

      afterAll(() => instance.close());

      it("writes the answer, completes the task and closes the job, and a second run of that job writes nothing", async () => {
        const owner = await kindCase.library(instance);
        const job = await openJobOf(instance, { kind: kindCase.kind, itemId: owner });
        const sent = await answeredAs(instance, { kindCase, job });

        await executeClaimed(instance.core, sent.job);

        assert.equal(taskRow(instance, sent.id).state, "done");
        assert.equal(jobRow(instance, job.id).state, "done");
        assert.ok(kindCase.wrote(instance, owner));

        const written = libraryDump(instance, job.id);

        await executeClaimed(instance.core, sent.job);

        assert.equal(libraryDump(instance, job.id), written);
      });
    });
  }
});
