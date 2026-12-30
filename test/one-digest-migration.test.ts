import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { it } from "vitest";
import { z } from "zod";

import { openDatabase } from "../src/targets/node/database.ts";

const MIGRATIONS = join(import.meta.dirname, "..", "migrations");
const EARLIER = ["0000_library.sql", "0001_daily_copy.sql"];

const LIBRARY = `
  insert into topics (id, key, name) values (1, 'backups', 'Backups');
  insert into tags (id, key, name) values (1, 'sqlite', 'SQLite');
  insert into items (id, source, kind, normalized_url, original_url, saved_at, title, post_text, topic_id, reading_progress, read_to_end) values
    (1, 'reddit', 'reddit-post', 'https://r.example/1', 'https://r.example/1', 1, 'A thread', 'Its text.', 1, null, 0),
    (2, 'x', 'x-post', 'https://x.example/2', 'https://x.example/2', 1, 'A post', char(0) || 'Its text. ', 1, 40, 0),
    (3, 'article', 'article', 'https://a.example/3', 'https://a.example/3', 1, 'An article', 'Its text.', null, null, 1);
  insert into item_tags (item_id, tag_id) values (1, 1), (2, 1);
  insert into threads (item_id, source, generation) values (1, 'reddit', 0), (2, 'x', 0);
  insert into thread_comments (item_id, source, generation, position, id, depth, kind, body, eligible, by_author, kept) values
    (1, 'reddit', 0, 0, 'c1', 0, 'comment', 'A reply.', 1, 0, 1), (2, 'x', 0, 0, '21', 0, 'comment', 'A reply.', 1, 0, 1);
  insert into digests (item_id, title, summary, key_points, generation, created_at) values
    (1, 'One', 'A Summary.', '["Point"]', 0, 1), (2, 'Two', 'A Summary.', '["Point"]', 0, 1);
  insert into highlights (id, item_id, comment_id, exact, prefix, suffix, hint, created_at, status, start) values
    (1, 1, 'c1', 'reply', 'A ', '.', 2, 1, 'attached', 2), (2, 2, '21', 'reply', 'A ', '.', 2, 1, 'attached', 2);
  insert into notes (item_id, body, revision, updated_at) values (1, 'Mine.', 1, 1), (2, 'Mine too.', 1, 1);
  insert into related_items (item_id, related_id, position, reason) values (1, 2, 0, 'Same subject');
  insert into settings (id, provider, base_url, model, sealed_key) values (1, 'openrouter', 'https://ai.example', 'free/model', 'sealed');
  insert into log_entries (at, action, item_id) values (1, 'digest', 2);
  insert into proposals (id, kind, reason, state) values (1, 'tag-merge', 'Same.', 'open');
  insert into jobs (kind, item_id, state, next_attempt_at, attempts, stale_requeues) values ('proposals', null, 'queued', 1, 0, 0), ('digest', 2, 'queued', 1, 0, 0);
`;

const UNFINISHED_RESTORE =
  "insert into restores (id, state, part_manifest, bytes, parts, created_at, updated_at) values (1, 'uploading', '{}', 1, 1, 1, 1);";

const FAILED_RESTORE = `
  ${UNFINISHED_RESTORE}
  update restores set state = 'running', phase = 'check';
  update restores set wrote = 1;
  update restores set state = 'failed', failure = 'unreadable';`;

const LATER_RESTORE = `
  insert into restores (id, state, part_manifest, bytes, parts, created_at, updated_at) values (2, 'uploading', '{}', 1, 1, 1, 1);
  update restores set state = 'running', phase = 'check' where id = 2;
  update restores set state = 'done', phase = 'finish', wrote = 1 where id = 2;`;

const Cells = z.record(z.string(), z.unknown());

type Table = (query: string) => ReadonlyArray<ReadonlyArray<unknown>>;

function olderLibrary(folder: string, script: string): string {
  const earlier = join(folder, "earlier");
  const file = join(folder, "threadsift.db");

  mkdirSync(earlier);
  for (const name of EARLIER) copyFileSync(join(MIGRATIONS, name), join(earlier, name));
  openDatabase(file, earlier).close();

  using database = new DatabaseSync(file);

  database.exec(LIBRARY + script);

  return file;
}

function reading<Read>(file: string, read: (table: Table) => Read): Read {
  using database = new DatabaseSync(file, { readOnly: true });

  return read((query) =>
    database
      .prepare(query)
      .all()
      .map((row) => Object.values(Cells.parse(row))),
  );
}

const everything = (file: string) =>
  reading(file, (table) => {
    const names = table("select name from sqlite_master where type = 'table' order by name");

    return names.map(([name]) => [name, table(`select * from "${String(name)}"`)]);
  });

function converted(file: string): void {
  openDatabase(file, MIGRATIONS).close();
}

it("keeps every Item, Note, Highlight and Tag, and drops the Reddit text and what removed features stored", () => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-migration-"));
  const file = olderLibrary(folder.path, "");

  converted(file);

  const held = reading(file, (table) => ({
    items: table("select id, title, hex(post_text), topic_id, opened from items order by id"),
    tags: table("select item_id, tag_id from item_tags order by item_id"),
    comments: table("select item_id, id, kept from thread_comments"),
    digests: table("select item_id, title, key_points, from_comments from digests"),
    highlights: table("select id, item_id, exact, status, start from highlights order by id"),
    notes: table("select item_id, body from notes order by item_id"),
    related: table("select item_id, related_id, reason from related_items"),
    provider: table("select provider from settings"),
    language: table("select language from ai_settings_revision"),
    jobs: table("select kind, state from jobs"),
    dropped: table(
      "select name from sqlite_master where name in ('log_entries', 'proposals', 'topic_pages')",
    ),
    broken: table("pragma foreign_key_check"),
  }));

  assert.deepEqual(held, {
    items: [
      [1, "A thread", "", 1, 0],
      [2, "A post", Buffer.from("\0Its text. ").toString("hex").toUpperCase(), 1, 1],
      [3, "An article", Buffer.from("Its text.").toString("hex").toUpperCase(), null, 1],
    ],
    tags: [
      [1, 1],
      [2, 1],
    ],
    comments: [[2, "21", 1]],
    digests: [[2, "Two", '["Point"]', "[]"]],
    highlights: [
      [1, 1, "reply", "gone", null],
      [2, 2, "reply", "attached", 2],
    ],
    notes: [
      [1, "Mine."],
      [2, "Mine too."],
    ],
    related: [[1, 2, "Same subject"]],
    provider: [],
    language: [["en"]],
    jobs: [["digest", "queued"]],
    dropped: [],
    broken: [],
  });
});

it.each([
  { why: "a Restore is unfinished", script: UNFINISHED_RESTORE, error: /guards_restore/u },
  {
    why: "the newest Restore failed after it wrote rows",
    script: FAILED_RESTORE,
    error: /guards_restore/u,
  },
  {
    why: "its last steps fail",
    script: "drop index items_resurfaced_on;",
    error: /items_resurfaced_on/u,
  },
])("changes nothing when $why", ({ script, error }) => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-migration-"));
  const file = olderLibrary(folder.path, script);
  const before = everything(file);

  assert.throws(() => {
    converted(file);
  }, error);
  assert.deepEqual(everything(file), before);
});

it.each([
  { why: "was cancelled", script: "update restores set state = 'cancelled', failure = null;" },
  { why: "was followed by one that finished", script: LATER_RESTORE },
])("converts a library whose failed Restore $why", ({ script }) => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-migration-"));
  const file = olderLibrary(folder.path, FAILED_RESTORE + script);

  converted(file);

  assert.deepEqual(
    reading(file, (table) => table("select item_id, from_comments from digests")),
    [[2, "[]"]],
  );
});
