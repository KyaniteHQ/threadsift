import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { beforeAll } from "vitest";

import { watchedStatements } from "./database-connection.ts";
import { instanceDatabase } from "./instance-database.ts";
import { rescansOf } from "./statement-plans.ts";

const NESTED = /^\s*(?:select|with|insert|update|delete)\b.*\bselect\b/isu;

const judged = new Set<string>();

beforeAll(() => {
  const statements = new Set<string>();
  const watching = watchedStatements(({ sql }) => {
    if (!NESTED.test(sql) || judged.has(sql)) return;

    judged.add(sql);
    statements.add(sql);
  });

  return () => {
    watching[Symbol.dispose]();

    if (statements.size === 0) return;

    using instance = instanceDatabase();
    using database = new DatabaseSync(instance.file, { readOnly: true });

    const rescans = rescansOf(database, [...statements]);

    assert.ok(rescans.length === 0, rescans.join("\n\n"));
  };
});
