import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

import { describe, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");

describe("the released files of bot/ match the hashes and tags that name them", () => {
  it("passes on the files of the repository, so the gate fails when a change leaves them out of date", () => {
    const checked = spawnSync("bash", [join(ROOT, "tools", "bot-release.sh"), "check"], {
      encoding: "utf8",
      env: { PATH: process.env["PATH"], HOME: process.env["HOME"] },
    });

    assert.deepEqual([checked.status, checked.stderr], [0, ""]);
  });
});
