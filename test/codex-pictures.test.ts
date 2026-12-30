import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import sharp from "sharp";
import { it } from "vitest";
import type { TestContext } from "vitest";

import { imageSize } from "../src/core/contract/image-size.ts";
import { fakeCodex } from "./codex-fixtures.ts";

const COMPLETED = `print '{"type":"turn.completed"}'`;
const DRAWS =
  'mkdir -p "$CODEX_HOME/generated_images/new"; cp "$CODEX_HOME/../drawn" "$CODEX_HOME/generated_images/new/call.png"';

async function installed(t: TestContext, exec: string, withSetpriv = true) {
  const root = mkdtempSync(join(tmpdir(), "threadsift-codex-"));

  t.onTestFinished(() => {
    rmSync(root, { recursive: true });
  });
  mkdirSync(join(root, "bin"));
  mkdirSync(join(root, "home/generated_images/older"), { recursive: true });
  writeFileSync(
    join(root, "drawn"),
    await sharp({ create: { width: 900, height: 600, channels: 3, background: "teal" } })
      .png()
      .toBuffer(),
  );

  if (withSetpriv) {
    writeFileSync(
      join(root, "bin/setpriv"),
      `#!/bin/sh
printf '%s\\n' "$@" > '${root}/boundary'
while [ "$1" != "--" ]; do shift; done
shift
exec "$@"
`,
      { mode: 0o755 },
    );
  }

  const { pictures } = await fakeCodex(root, { exec });

  return { root, pictures, left: () => readdirSync(join(root, "home/generated_images")) };
}

it("draws inside the boundary, hands over a small WebP and deletes only its own folder", async (t) => {
  const { root, pictures, left } = await installed(t, `${DRAWS}; ${COMPLETED}`);
  const run = await pictures?.("A request");

  assert.ok(run?.kind === "made");
  assert.deepEqual(imageSize(run.webp, "image/webp"), { width: 768, height: 512 });
  assert.deepEqual(left(), ["older"]);

  const args = readFileSync(join(root, "boundary"), "utf8").trimEnd().split("\n");
  const command = args.indexOf("--");
  const rules = args.slice(0, command).filter((arg) => arg.startsWith("path-beneath:"));

  assert.deepEqual(args.slice(0, 3), ["--no-new-privs", "--landlock-access", "fs"]);
  assert.deepEqual(
    rules.filter((rule) => !rule.includes("/threadsift-cli-")),
    [
      "path-beneath:execute,read-file,read-dir:/usr",
      "path-beneath:read-file,read-dir:/etc/ssl",
      "path-beneath:read-file:/etc/resolv.conf",
      "path-beneath:read-file:/etc/hosts",
      "path-beneath:read-file:/etc/nsswitch.conf",
      "path-beneath:read-file,write-file:/dev/null",
      `path-beneath:execute,read-file,read-dir:${root}/lib/node_modules/`,
      `path-beneath::${root}/home`,
    ],
  );
  assert.equal(rules.length, 9);
  assert.deepEqual(args.slice(command + 1, command + 3), [join(root, "bin/codex"), "exec"]);
});

it.for([
  { name: "Codex fails after it drew", exec: `${DRAWS}; ${COMPLETED}; exit 1`, kind: "not-run" },
  { name: "the turn does not complete", exec: DRAWS, kind: "not-run" },
  { name: "Codex draws nothing", exec: COMPLETED, kind: "no-picture" },
  {
    name: "the file is no PNG",
    exec: `echo text > "$CODEX_HOME/../drawn"; ${DRAWS}; ${COMPLETED}`,
    kind: "no-picture",
  },
  {
    name: "the PNG is too large",
    exec: `truncate -s 17M "$CODEX_HOME/../drawn"; ${DRAWS}; ${COMPLETED}`,
    kind: "no-picture",
  },
])("gives no picture and leaves no folder when $name", async ({ exec, kind }, t) => {
  const { pictures, left } = await installed(t, exec);

  assert.deepEqual(await pictures?.("A request"), { kind });
  assert.deepEqual(left(), ["older"]);
});

it("offers no pictures where the boundary cannot be drawn", async (t) => {
  assert.equal((await installed(t, COMPLETED, false)).pictures, null);
});

it("never runs Codex twice at once", async (t) => {
  const lock = '"$CODEX_HOME/../lock"';
  const { pictures } = await installed(
    t,
    `mkdir ${lock} || exit 1; sleep 0.2; rmdir ${lock}; ${COMPLETED}`,
  );

  assert.deepEqual(await Promise.all([pictures?.("One"), pictures?.("Two")]), [
    { kind: "no-picture" },
    { kind: "no-picture" },
  ]);
});
