import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

const RUNNER = join(import.meta.dirname, "..", "tools", "test-shards.ts");

const passing = 'import { it } from "node:test";\nit("passes", () => {});\n';
const failing =
  'import { it } from "node:test";\nit("fails", () => {\n  throw new Error("boom");\n});\n';

const skipped =
  'import { it } from "node:test";\nit("skips", { skip: true }, () => {});\nit("waits", { todo: true }, () => {});\n';
const emptyTable =
  'import { describe, it } from "node:test";\ndescribe("cases", () => {\n  for (const name of []) it(name, () => {});\n});\n';

function exitOfTwoShards(second: string): number | null {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-shards-exit-"));

  mkdirSync(join(folder.path, "test"));
  writeFileSync(join(folder.path, "test", "first.test.mjs"), passing);
  writeFileSync(join(folder.path, "test", "second.test.mjs"), second);

  return spawnSync(process.execPath, [RUNNER, "2"], {
    cwd: folder.path,
    env: { PATH: process.env["PATH"] ?? "" },
  }).status;
}

describe("the test command", () => {
  it("exits 0 when every shard passes and 1 when one shard fails", () => {
    assert.deepEqual([exitOfTwoShards(passing), exitOfTwoShards(failing)], [0, 1]);
  });

  it("exits 1 when no test of a file passes: no tests, only skipped ones, or an empty table", () => {
    assert.deepEqual(
      [exitOfTwoShards(""), exitOfTwoShards(skipped), exitOfTwoShards(emptyTable)],
      [1, 1, 1],
    );
  });
});
