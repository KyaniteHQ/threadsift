import assert from "node:assert/strict";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { it } from "vitest";

import { CLAIMS_BEFORE_THE_FIRST } from "../src/core/schema/job-tables.ts";
import {
  OPEN_RESTORES,
  assertRefusedWhole,
  converted,
  olderLibrary,
  reading,
} from "./migration-fixtures.ts";

const NEXT = "0009";

const JOBS =
  "select id, kind, item_id, state, attempts, next_attempt_at, claim_expires from jobs order by id";

const LIBRARY = `
  insert into items (id, source, kind, normalized_url, original_url, saved_at) values
    (1, 'x', 'x-post', 'https://x.com/i/status/1', 'https://x.com/i/status/1', 1);
  insert into jobs (id, kind, item_id, address, state, next_attempt_at, attempts, stale_requeues, claim_expires) values
    (3, 'fetch', 1, 'https://x.com/i/status/1', 'running', 5, 2, 1, 9),
    (4, 'digest', 1, null, 'queued', 6, 0, 0, null);`;

it("keeps every job, and drops the answers of a job once it ends", () => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-migration-"));
  const file = olderLibrary(folder.path, NEXT, LIBRARY);
  const before = reading(file, (table) => table(JOBS));

  converted(file);
  assert.equal(before.length, 2);
  assert.deepEqual(
    reading(file, (table) => [table(JOBS), table("select distinct claims from jobs")]),
    [before, [[CLAIMS_BEFORE_THE_FIRST]]],
  );

  using database = new DatabaseSync(file);

  database.exec(
    "insert into x_api_answers (job_id, position, request, answer) values (3, 0, '{}', 'post'), (4, 0, '{}', null); update jobs set state = 'done' where id = 3;",
  );
  assert.deepEqual(
    reading(file, (table) => table("select job_id from x_api_answers")),
    [[4]],
  );
});

it.each(OPEN_RESTORES)("changes nothing when $why", ({ script, error }) => {
  assertRefusedWhole(NEXT, LIBRARY + script, error);
});
