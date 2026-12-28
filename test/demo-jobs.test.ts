import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { abandonRunning, claimNextDue, runJob } from "../src/core/compose/jobs.ts";
import { Instance } from "./instance.ts";

const DUE = 1;
const RUNNING = 2;
const FAR = 9_000_000_000_000;

const jobRows = (instance: Instance) =>
  instance.database.rows(
    z.object({ id: z.number(), state: z.string(), claim_expires: z.number().nullable() }),
    "select id, state, claim_expires from jobs order by id",
  );

describe("a demo Instance runs no jobs, whichever target asks", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ demo: true });
    instance.database.script(`
      insert into items (id, source, kind, normalized_url, original_url, saved_at) values
        (1, 'other', 'link', 'https://example.com/1', 'https://example.com/1', 1),
        (2, 'other', 'link', 'https://example.com/2', 'https://example.com/2', 1);
      insert into jobs (id, kind, item_id, address, state, attempts, next_attempt_at, claim_expires, stale_requeues) values
        (${String(DUE)}, 'fetch', 1, 'https://example.com/1', 'queued', 0, 0, null, 0),
        (${String(RUNNING)}, 'fetch', 2, 'https://example.com/2', 'running', 0, 0, ${String(FAR)}, 0);
    `);
  });

  afterAll(() => instance.close());

  it("leaves a due job and a running job as they are", async () => {
    const before = jobRows(instance);

    await runJob(instance.core, DUE);
    assert.equal(await claimNextDue(instance.core), null);
    await abandonRunning(instance.core);
    assert.deepEqual(jobRows(instance), before);
  });
});
