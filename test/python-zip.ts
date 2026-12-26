import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PYTHON_LISTING = [
  "import sys, zipfile",
  "files = zipfile.ZipFile(sys.argv[1]).infolist()",
  "print(len(files), files[-1].filename, '%d-%02d-%02d' % files[-1].date_time[:3])",
].join("\n");

export function listedByPython(zip: Uint8Array): string {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-zip-"));

  const file = join(folder.path, "many.zip");

  writeFileSync(file, zip);

  const run = spawnSync("python3", ["-I", "-c", PYTHON_LISTING, file], {
    encoding: "utf8",
    env: { PATH: process.env["PATH"] ?? "" },
  });

  assert.equal(run.status, 0, run.stderr);

  return run.stdout.trim();
}
