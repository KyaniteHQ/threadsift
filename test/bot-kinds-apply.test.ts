import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { DIGEST_ANSWER, KIND_CASES, caseOf } from "./bot-kinds-cases.ts";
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

  it("keeps no comment that the bot did not get, although the thread holds it", async () => {
    const instance = await botInstance();

    try {
      const digest = caseOf("digest");
      const owner = await digest.library(instance);
      const job = await openJobOf(instance, { kind: "digest", itemId: owner });
      const sent = await answeredAs(instance, {
        kindCase: {
          ...digest,
          fits: () => ({ ...DIGEST_ANSWER, keptComments: ["t1_c1", "t1_unsent"] }),
        },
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
    } finally {
      await instance.close();
    }
  });
});
