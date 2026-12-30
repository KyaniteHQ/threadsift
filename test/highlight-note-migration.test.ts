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

const NEXT = "0008";

const LIBRARY = `
  insert into items (id, source, kind, normalized_url, original_url, saved_at) values
    (1, 'article', 'article', 'https://a.example/1', 'https://a.example/1', 1);
  insert into highlights (id, item_id, comment_id, exact, prefix, suffix, hint, created_at, status, start) values
    (3, 1, null, 'a passage', '', char(0) || 'after', 4, 5, 'attached', 4),
    (8, 1, 'c1', char(8195) || 'gone', 'before', '', 0, 6, 'gone', null),
    (9, 1, null, 'removed', '', '', 0, 7, 'gone', null);
  delete from highlights where id = 9;
  insert into exports (id, state, tally, created_at, updated_at, changes_from) values (1, 'running', '{}', 1, 1, 0);
  insert into jobs (id, kind, export_id, state, next_attempt_at, attempts, stale_requeues) values
    (5, 'export', 1, 'running', 7, 0, 0);`;

const HELD =
  "id, item_id, comment_id, hex(exact), prefix, hex(suffix), hint, created_at, status, start";

it("keeps every Highlight as it was, without a note, and ends an open Export", () => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-migration-"));
  const file = olderLibrary(folder.path, NEXT, LIBRARY);
  const kept = `select ${HELD} from highlights order by id`;
  const before = reading(file, (table) => table(kept));

  converted(file);

  const held = reading(file, (table) => ({
    highlights: table(kept),
    notes: table("select note, note_revision from highlights"),
    exported: table(
      "select jobs.state, exports.state as run from jobs join exports on exports.id = export_id",
    ),
    counter: table("select seq from sqlite_sequence where name = 'highlights'"),
  }));

  assert.equal(before.length, 2);
  assert.deepEqual(held, {
    highlights: before,
    notes: [
      [null, 0],
      [null, 0],
    ],
    exported: [["done", "failed"]],
    counter: [[9]],
  });
});

it.each(OPEN_RESTORES)("changes nothing when $why", ({ script, error }) => {
  assertRefusedWhole(NEXT, LIBRARY + script, error);
});
