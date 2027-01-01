import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { it } from "vitest";

import { NEWEST_MIGRATION } from "../src/features/backup/core/daily-copy-rules.ts";

it("keeps the Daily copy on the newest migration and only its snapshot in meta", () => {
  const migrations = readdirSync("migrations")
    .filter((name) => name.endsWith(".sql"))
    .toSorted();
  assert.equal(NEWEST_MIGRATION, migrations.at(-1));

  const entries = readdirSync("migrations/meta", { withFileTypes: true });
  assert.equal(entries.length, 1);
  const [folder] = entries;
  assert.ok(folder !== undefined && folder.isDirectory());
  const files = readdirSync(join("migrations/meta", folder.name), { withFileTypes: true });
  assert.deepEqual(
    files.map((file) => file.name),
    ["snapshot.json"],
  );
  assert.ok(files[0]?.isFile() === true);
});
