import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempDisposableSync, readdirSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, it, vi } from "vitest";

import { inEmptyFolder } from "../src/targets/node/cli-process.ts";
import { startOperatorCode } from "../src/targets/node/operator-code.ts";

const MODULE = join(import.meta.dirname, "..", "src", "targets", "node", "cli-process.ts");

const KILLED_IN_A_RUN = `
  const { inEmptyFolder } = await import(process.argv[1]);
  await inEmptyFolder(() => process.kill(process.pid, "SIGKILL"));
`;

const start = async (dataDir: string, home?: string) => {
  const claude = { path: "", configDir: undefined, token: undefined, apiKey: undefined };
  const operator = await startOperatorCode({
    claude,
    codex: { path: "", home, dataDir },
    fetchers: undefined,
  });

  operator.stop();
};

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
    await start(join(folder.path, "data"));
    assert.deepEqual(
      readdirSync(folder.path)
        .map((name) => join(folder.path, name))
        .toSorted(),
      [used, ...others.map((name) => join(folder.path, name))].toSorted(),
    );
  });
});

it("removes at the start the pictures of a killed run from its own Codex home only", async () => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-left-"));

  const data = join(folder.path, "data");
  const own = join(data, "codex");
  const elsewhere = join(folder.path, "elsewhere");
  const linked = join(data, "linked");

  for (const home of [own, elsewhere]) {
    mkdirSync(join(home, "generated_images", "drawn"), { recursive: true });
  }
  symlinkSync(elsewhere, linked);

  await start(data);
  await start(data, elsewhere);
  await start(data, linked);

  assert.equal(existsSync(join(own, "generated_images")), false);
  assert.ok(existsSync(join(elsewhere, "generated_images", "drawn")));
});
