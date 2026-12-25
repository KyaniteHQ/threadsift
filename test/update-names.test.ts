import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, it } from "vitest";

const TOOL = join(import.meta.dirname, "..", "tools", "update-names.sh");
const RELEASE = { worker: "threadsift", database: "threadsift", archive: "threadsift-archive" };

function update(copy: unknown) {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-update-names-"));
  const write = (name: string, text: string): string => {
    writeFileSync(join(folder.path, name), text);

    return join(folder.path, name);
  };
  const release = write("release.json", JSON.stringify(RELEASE));
  const body = write("body.md", "The release body.\n");
  const { status } = spawnSync(
    "bash",
    [TOOL, write("copy.json", JSON.stringify(copy)), release, body],
    { encoding: "utf8" },
  );
  const names: unknown = JSON.parse(readFileSync(release, "utf8"));

  return { status, names, body: readFileSync(body, "utf8") };
}

describe("an update keeps the names of the copy's own resources", () => {
  it("keeps each name of the copy, takes a new one from the release and lists it", () => {
    const { status, names, body } = update({ worker: "mine", database: "my-db", gone: "old" });

    assert.equal(status, 0);
    assert.deepEqual(names, {
      worker: "mine",
      database: "my-db",
      archive: "threadsift-archive",
    });
    assert.match(body, /^The release body\.\n[^]*\n- `archive`: `threadsift-archive`\n$/u);
  });

  it("stops at a name that is empty, so the update never points the copy at another database", () => {
    const { status, names } = update({ worker: "mine", database: "" });

    assert.equal(status, 1);
    assert.deepEqual(names, RELEASE);
  });
});
