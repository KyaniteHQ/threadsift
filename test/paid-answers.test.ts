import assert from "node:assert/strict";

import { it } from "vitest";

import { databaseOf, instanceDatabase } from "./instance-database.ts";

it("drops only the paid answers of the job that ends", () => {
  using instance = instanceDatabase();
  const database = databaseOf(instance.file);
  database.script(`
  insert into items (id, source, kind, normalized_url, original_url, saved_at) values
    (1, 'x', 'x-post', 'https://x.com/i/status/1', 'https://x.com/i/status/1', 1);
  insert into jobs (id, kind, item_id, address, state, next_attempt_at, attempts, stale_requeues, claim_expires) values
    (3, 'fetch', 1, 'https://x.com/i/status/1', 'running', 5, 2, 1, 9),
    (4, 'digest', 1, null, 'queued', 6, 0, 0, null);
  insert into x_api_answers (job_id, position, request, answer) values (3, 0, '{}', 'post'), (4, 0, '{}', null);
  update jobs set state = 'done' where id = 3;`);
  assert.equal(database.rowCount("x_api_answers"), 1);
  assert.equal(database.rowCount("x_api_answers", "job_id = 4"), 1);
});
