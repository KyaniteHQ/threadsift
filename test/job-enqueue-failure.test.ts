import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { enqueueItemJobs } from "../src/core/kernel/job-rows.ts";
import { Instance } from "./instance.ts";

const LineSchema = z.looseObject({ event: z.string(), databaseCode: z.string().optional() });

describe("a job that cannot be queued is logged with the database's own code", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  after(() => instance.close());

  it("names the database code of the failed read beside the error class", async (t) => {
    const logged = t.mock.method(console, "error", () => {});

    instance.database.exec("alter table jobs rename to jobs_moved");
    await enqueueItemJobs(instance.core, 1);
    instance.database.exec("alter table jobs_moved rename to jobs");

    assert.deepEqual(
      logged.mock.calls.map(({ arguments: [line] }) => LineSchema.parse(JSON.parse(String(line)))),
      [
        {
          event: "jobs-not-queued",
          itemId: 1,
          error: "DrizzleQueryError",
          databaseCode: "1",
        },
      ],
    );
  });
});
