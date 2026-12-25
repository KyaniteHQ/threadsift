import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { it } from "vitest";

const ANY_DATABASE = "00000000-0000-4000-8000-000000000000";

it("applies every migration to an empty database with the command of the live deploy", () => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-d1-"));
  const { status, stderr } = spawnSync(
    "pnpm",
    [
      "exec",
      "cf",
      "d1",
      "migrations",
      "apply",
      ANY_DATABASE,
      "--local",
      "--persist-to",
      folder.path,
    ],
    {
      encoding: "utf8",
      env: { ...process.env, CF_SEND_TELEMETRY: "false", CLOUDFLARE_CF_FETCH_ENABLED: "false" },
    },
  );

  assert.equal(status, 0, stderr);
});
