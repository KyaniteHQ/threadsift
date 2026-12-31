import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempDisposableSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, it, vi } from "vitest";

import { inEmptyFolder, leftFoldersRemoved } from "../src/targets/node/cli-process.ts";

const MODULE = join(import.meta.dirname, "..", "src", "targets", "node", "cli-process.ts");

const KILLED_IN_A_RUN = `
  const { inEmptyFolder } = await import(process.argv[1]);
  await inEmptyFolder(() => process.kill(process.pid, "SIGKILL"));
`;

afterEach(() => {
  vi.unstubAllEnvs();
});

it("removes at the start the folder of a killed run, and no folder that is in use or not its own", async () => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-left-"));

  vi.stubEnv("TMPDIR", folder.path);

  const killed = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", KILLED_IN_A_RUN, MODULE],
    { env: { ...process.env, TMPDIR: folder.path } },
  );

  assert.equal(killed.signal, "SIGKILL");
  assert.equal(readdirSync(folder.path).length, 1);

  const others = [`threadsift-cli-${String(process.ppid)}-abcdef`, "threadsift-files-abcdef"];

  for (const name of others) mkdirSync(join(folder.path, name));
  mkdirSync(join(folder.path, `threadsift-cli-${String(process.pid)}-abcdef`));

  await inEmptyFolder(async (used) => {
    await leftFoldersRemoved();
    assert.deepEqual(
      readdirSync(folder.path)
        .map((name) => join(folder.path, name))
        .toSorted(),
      [used, ...others.map((name) => join(folder.path, name))].toSorted(),
    );
  });
});
