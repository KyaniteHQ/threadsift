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

const NEXT = "0011";

const LIBRARY = `
  insert into items (id, source, kind, normalized_url, original_url, saved_at) values
    (1, 'article', 'article', 'https://a.example/1', 'https://a.example/1', 1),
    (2, 'article', 'article', 'https://a.example/2', 'https://a.example/2', 2);
  insert into digests (id, item_id, title, key_points, from_comments, comments_read, generation, created_at) values
    (4, 1, 'Ba' || char(351) || 'l' || char(305) || 'k', '["Bir"]', '[{"comment":"c1","text":"A line."}]', 3, 0, 5),
    (7, 2, 'Removed', '[]', '[]', null, 0, 6);
  delete from digests where id = 7;
  insert into exports (id, state, tally, created_at, updated_at, changes_from) values (1, 'running', '{}', 1, 1, 0);
  insert into jobs (id, kind, export_id, state, next_attempt_at, attempts, stale_requeues) values
    (5, 'export', 1, 'running', 7, 0, 0);`;

const HELD = "id, item_id, title, key_points, from_comments, comments_read, generation, created_at";

it("keeps every Digest as it was, in a language nobody knows, and ends an open Export", () => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-migration-"));
  const file = olderLibrary(folder.path, NEXT, LIBRARY);
  const kept = `select ${HELD} from digests order by id`;
  const before = reading(file, (table) => table(kept));

  converted(file);

  const held = reading(file, (table) => ({
    digests: table(kept),
    languages: table("select language, post_language from digests"),
    exported: table(
      "select jobs.state, exports.state as run from jobs join exports on exports.id = export_id",
    ),
    counter: table("select seq from sqlite_sequence where name = 'digests'"),
  }));

  assert.equal(before.length, 1);
  assert.deepEqual(held, {
    digests: before,
    languages: [[null, null]],
    exported: [["done", "failed"]],
    counter: [[7]],
  });
});

it.each(OPEN_RESTORES)("changes nothing when $why", ({ script, error }) => {
  assertRefusedWhole(NEXT, LIBRARY + script, error);
});
