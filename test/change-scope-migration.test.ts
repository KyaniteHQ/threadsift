import assert from "node:assert/strict";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { it } from "vitest";

import { converted, olderLibrary, reading } from "./migration-fixtures.ts";

const NEXT = "0007";

const SCOPES = [
  ['["read","add"]', '["read","add"]'],
  ['["read","add","digest","delete"]', '["read","add","change","delete"]'],
  ['["digest","add"]', '["change","add"]'],
  ['["read","digest"]', '["read"]'],
  ['["read","digest","delete"]', '["read","delete"]'],
  ['["digest"]', "[]"],
  ['["read","delete"]', '["read","delete"]'],
  ["[", "["],
  ['{"digest":true}', '{"digest":true}'],
  ['{"x":"digest","y":"add"}', '{"x":"digest","y":"add"}'],
  ['["delete",null,"digest"]', '["delete",null,"digest"]'],
] as const;

it("gives the Change right only to an agent token that could add, and touches no unreadable list", () => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-migration-"));
  const rows = SCOPES.map(([held], at) => `('token ${String(at)}', '${String(at)}', 1, '${held}')`);
  const file = olderLibrary(
    folder.path,
    NEXT,
    `insert into agent_tokens (name, digest, created_at, scopes) values ${rows.join(", ")}`,
  );

  converted(file);

  assert.deepEqual(
    reading(file, (table) => table("select scopes from agent_tokens order by id")),
    SCOPES.map(([, given]) => [given]),
  );
});
