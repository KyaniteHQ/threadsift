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

const NEXT = "0012";

const LIBRARY = `
  insert into restores (id, state, part_manifest, bytes, parts, created_at, updated_at) values (1, 'uploading', '{}', 1, 1, 1, 1);
  update restores set state = 'running', phase = 'check';
  update restores set wrote = 1;
  update restores set state = 'done';
  insert into agent_tokens (id, name, digest, created_at, last_used_at, scopes, daily_budget) values
    (3, 'an agent', 'a', 1, 2, '["read","add"]', 5),
    (4, 'without a limit', 'b', 1, null, '[]', null);
  insert into items (id, source, kind, normalized_url, original_url, saved_at, added_by_token) values
    (1, 'article', 'article', 'https://a.example/1', 'https://a.example/1', 1, 3),
    (2, 'article', 'article', 'https://a.example/2', 'https://a.example/2', 2, null);
  insert into digests (id, item_id, title, key_points, generation, created_at) values (4, 1, 'One', '["A point"]', 0, 5);
  insert into related_items (item_id, related_id, position, reason) values
    (1, 2, 0, char(8195) || 'Both' || char(0) || 'are about stars.'), (2, 1, 4, 'Same subject');
  insert into waiting_links (normalized_url, typed_url, state, day_started_at, last_tried_at, next_try_at, claim, added_by_token) values
    ('https://t.co/late', 'https://t.co/late', 'unreached', 1, 2, 3, 'c', 3),
    ('https://t.co/gone', 'https://t.co/gone', 'not-found', null, null, null, null, null);
  insert into ai_tasks (id, kind, inputs, input_revision, executor, deadline, state, purpose) values
    (6, 'tidy', '{}', 0, 'provider', 0, 'done', 'work');
  insert into exports (id, state, tally, created_at, updated_at, changes_from) values (1, 'running', '{}', 1, 1, 0);
  insert into jobs (id, kind, export_id, state, next_attempt_at, attempts, stale_requeues) values
    (5, 'export', 1, 'running', 7, 0, 0);`;

const KEPT = [
  "select id, name, digest, created_at, last_used_at, scopes, daily_budget from agent_tokens",
  "select * from items",
  "select * from digests",
  "select item_id, related_id, position, hex(reason) from related_items",
  "select normalized_url, typed_url, state, day_started_at, last_tried_at, next_try_at, claim, added_by_token from waiting_links",
  "select * from ai_tasks",
  "select * from restores",
];

it("keeps every row of a library that an earlier build filled or restored, and adds nothing to it that is not known", () => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-migration-"));
  const file = olderLibrary(folder.path, NEXT, LIBRARY);
  const before = reading(file, (table) => KEPT.map((query) => table(query)));

  converted(file);

  assert.deepEqual(
    before.map((rows) => rows.length),
    [2, 2, 1, 2, 2, 1, 1],
  );
  assert.deepEqual(
    reading(file, (table) => KEPT.map((query) => table(query))),
    before,
  );
  assert.deepEqual(
    reading(file, (table) => [
      table("select distinct added_day, added_count from agent_tokens"),
      table("select distinct reason_outdated from related_items"),
      table("select distinct leads_to from waiting_links"),
      table(
        "select jobs.state, exports.state as run from jobs join exports on exports.id = export_id",
      ),
    ]),
    [[[null, 0]], [[0]], [[null]], [["done", "failed"]]],
  );
});

it.each(OPEN_RESTORES)("changes nothing when $why", ({ script, error }) => {
  assertRefusedWhole(
    NEXT,
    LIBRARY.slice(LIBRARY.indexOf("insert into agent_tokens")) + script,
    error,
  );
});
