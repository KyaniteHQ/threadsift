import assert from "node:assert/strict";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { it } from "vitest";

import {
  OPEN_RESTORES,
  assertRefusedWhole,
  converted,
  olderLibrary,
  reading,
} from "./migration-fixtures.ts";

const NEXT = "0006";

const LIBRARY = `
  insert into topics (id, key, name) values (1, 'backups', 'Backups');
  insert into items (id, source, kind, normalized_url, original_url, saved_at, topic_id) values
    (1, 'article', 'article', 'https://a.example/1', 'https://a.example/1', 1, 1);
  insert into digests (item_id, title, key_points, generation, created_at) values (1, 'One', '["Point"]', 0, 1);
  insert into exports (id, state, tally, created_at, updated_at, changes_from) values (1, 'running', '{}', 1, 1, 0);
  insert into jobs (id, kind, item_id, export_id, address, state, next_attempt_at, attempts, stale_requeues, wait_reason) values
    (3, 'fetch', 1, null, 'https://a.example/1', 'queued', 5, 2, 1, null),
    (4, 'digest', 1, null, null, 'queued', 6, 0, 0, 'bot'),
    (5, 'export', null, 1, null, 'running', 7, 0, 0, null),
    (9, 'related_pick', 1, null, null, 'done', 8, 1, 0, null);
  delete from jobs where id = 9;`;

it("keeps every job of an Item with its number, and ends an open Export", () => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-migration-"));
  const file = olderLibrary(folder.path, NEXT, LIBRARY);
  const itemJobs =
    "select id, kind, item_id, export_id, restore_id, address, state, attempts, stale_requeues, attempt_generation, attempt_supplied, next_attempt_at, claim_expires, wait_reason from jobs where item_id is not null order by id";
  const before = reading(file, (table) => table(itemJobs));

  converted(file);

  const held = reading(file, (table) => ({
    jobs: table(itemJobs),
    exported: table(
      "select jobs.state, exports.state as run from jobs join exports on exports.id = export_id",
    ),
    counter: table("select seq from sqlite_sequence where name = 'jobs'"),
    items: table(
      "select items.id, topic_id, digests.title from items join digests on item_id = items.id",
    ),
    broken: table("pragma foreign_key_check"),
  }));

  assert.equal(before.length, 2);
  assert.deepEqual(held, {
    jobs: before,
    exported: [["done", "failed"]],
    counter: [[9]],
    items: [[1, 1, "One"]],
    broken: [],
  });
});

it.each(OPEN_RESTORES)("changes nothing when $why", ({ script, error }) => {
  assertRefusedWhole(NEXT, LIBRARY + script, error);
});
