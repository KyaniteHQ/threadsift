import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import sharp from "sharp";
import { it, vi } from "vitest";
import type { TestContext } from "vitest";

import { imageSize } from "../src/core/contract/image-size.ts";
import {
  NO_PICTURES,
  PLAN_LOGIN,
  RUNS_COMMANDS,
  callsOf,
  fakeCodex,
  startedCodex,
} from "./codex-fixtures.ts";
import type { FakeCodex } from "./codex-fixtures.ts";
import { withSteppedClock } from "./stepped-clock.ts";

const { setTimeout: realTimeout } = globalThis;

const PICTURES = '"$CODEX_HOME/generated_images"';
const STARTED = `print '{"type":"thread.started","thread_id":"ours"}'`;
const COMPLETED = `print '{"type":"turn.completed"}'`;
const DRAWS = `${STARTED}; mkdir -p ${PICTURES}/ours; cp "$CODEX_HOME/../drawn" ${PICTURES}/ours/call.png`;
const ANOTHER_DRAWS = `mkdir ${PICTURES}/another; cp "$CODEX_HOME/../drawn" ${PICTURES}/another/call.png`;

const SETPRIV = 'while [ "$1" != "--" ]; do shift; done; shift; exec "$@"';

interface Installed extends Partial<FakeCodex> {
  readonly setpriv?: string | null;
}

async function installed(
  t: TestContext,
  exec: string,
  { setpriv = SETPRIV, ...fake }: Installed = {},
) {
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

  if (setpriv !== null) {
    writeFileSync(
      join(root, "bin/setpriv"),
      `#!/bin/sh\nprintf '%s\\n' "$@" > '${root}/boundary'\n${setpriv}\n`,
      { mode: 0o755 },
    );
  }

  const cli = await fakeCodex(root, { ...fake, exec });

  return {
    root,
    cli,
    pictures: cli.pictures,
    left: () => readdirSync(join(root, "home/generated_images")),
  };
}

it("draws inside the boundary, hands over a small WebP and deletes only its own folder", async (t) => {
  const { root, pictures, left } = await installed(t, `${ANOTHER_DRAWS}; ${DRAWS}; ${COMPLETED}`);
  const run = await pictures?.("A request");

  assert.ok(run?.kind === "made");
  assert.deepEqual(imageSize(run.webp, "image/webp"), { width: 768, height: 512 });
  assert.deepEqual(left(), ["another", "older"]);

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

  const calls = [...callsOf(root, " debug prompt-input "), ...callsOf(root, "exec ")];

  assert.equal(calls.length, 2);
  assert.ok(calls.every((call) => !call.includes(NO_PICTURES)));
});

it.for([
  { name: "Codex fails after it drew", exec: `${DRAWS}; ${COMPLETED}; exit 1` },
  { name: "the turn does not complete", exec: DRAWS },
])("uses the picture when $name", async ({ exec }, t) => {
  const { pictures, left } = await installed(t, exec);

  assert.equal((await pictures?.("A request"))?.kind, "made");
  assert.deepEqual(left(), ["older"]);
});

it.for([
  { name: "Codex draws nothing", exec: `${STARTED}; ${COMPLETED}`, kind: "no-picture" },
  { name: "Codex fails before it draws", exec: `${STARTED}; exit 1`, kind: "failed" },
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
  {
    name: "a link stands in place of the file",
    exec: `${STARTED}; mkdir ${PICTURES}/ours; ln -s "$CODEX_HOME/../drawn" ${PICTURES}/ours/call.png; ${COMPLETED}`,
    kind: "no-picture",
  },
])("gives no picture and deletes only its own folder when $name", async ({ exec, kind }, t) => {
  const { root, pictures, left } = await installed(t, `${ANOTHER_DRAWS}; ${exec}`);

  assert.equal((await pictures?.("A request"))?.kind, kind);
  assert.deepEqual(left(), ["another", "older"]);
  assert.ok(existsSync(join(root, "drawn")));
});

it("opens and deletes nothing when a link stands in place of the folder", async (t) => {
  const { root, pictures } = await installed(
    t,
    `${ANOTHER_DRAWS}; ${STARTED}; ln -s another ${PICTURES}/ours; ${COMPLETED}`,
  );

  assert.equal((await pictures?.("A request"))?.kind, "no-picture");
  assert.deepEqual(readdirSync(join(root, "home/generated_images/another")), ["call.png"]);
});

const API_KEY_LOGIN = `print 'API key configured - sk-inven***00000
Authentication is checked when you send a request.' >&2`;

it.for<Installed & { readonly name: string; readonly kind?: "not-tried" }>([
  { name: "Codex is signed in with an API key", login: API_KEY_LOGIN },
  { name: "Codex names a login nobody knows", login: "print 'Logged in using ChatGPT Next' >&2" },
  { name: "Codex is signed out", login: "print 'Not logged in' >&2; exit 1", kind: "not-tried" },
  { name: "the sign-in check fails", login: `${PLAN_LOGIN}; exit 1` },
  {
    name: "Codex lists a tool",
    noToolWith: "tools.another=false",
    without: RUNS_COMMANDS,
  },
  { name: "the boundary is refused", setpriv: "exit 1" },
])("never starts Codex when $name", async ({ name: _name, kind = "failed", ...fake }, t) => {
  const { root, pictures } = await installed(t, `${DRAWS}; ${COMPLETED}`, fake);
  const logged = vi.spyOn(console, "warn");

  assert.equal((await pictures?.("A request"))?.kind, kind);
  assert.deepEqual(callsOf(root, "exec "), []);
  assert.equal(logged.mock.calls.length > 0, kind === "failed");
});

it("offers no pictures where the boundary cannot be drawn", async (t) => {
  assert.equal((await installed(t, COMPLETED, { setpriv: null })).pictures, null);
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

async function until(happened: () => boolean) {
  for (let waits = 0; !happened(); waits += 1) {
    assert.ok(waits < 500, "it never happened");
    await new Promise<void>((resolve) => {
      realTimeout(resolve, 20);
    });
  }
}

it("waits one minute for its turn, then gives Codex five minutes and keeps what a stopped run drew", async (t) => {
  const { root, pictures, left } = await installed(
    t,
    `${DRAWS}; touch "$CODEX_HOME/../drew"; sleep 60`,
  );

  await withSteppedClock(async (step) => {
    const ends: Array<string | undefined> = [];
    const ask = (request: string) =>
      void pictures?.(request).then((run) => ends.push(`${request} ${run.kind}`));

    ask("first");
    await until(() => existsSync(join(root, "drew")));
    ask("second");
    await step(59_999);
    assert.deepEqual(ends, []);
    await step(1);
    await until(() => ends.length === 1);
    assert.deepEqual(ends, ["second not-tried"]);
    await step(4 * 60_000);
    await until(() => ends.length === 2);
    assert.deepEqual(ends, ["second not-tried", "first made"]);
  });
  assert.deepEqual(left(), ["older"]);
});

it.for([
  { drew: false, exec: `${STARTED}; mkdir ${PICTURES}/ours`, kind: "not-tried" },
  { drew: true, exec: DRAWS, kind: "made" },
])("answers $kind when the app stops during a run (drew: $drew)", async ({ exec, kind }, t) => {
  const { root, cli, pictures, left } = await installed(
    t,
    `${exec}; touch "$CODEX_HOME/../ready"; sleep 60`,
  );
  const run = pictures?.("A request");

  await until(() => existsSync(join(root, "ready")));
  cli.stop();
  assert.equal((await run)?.kind, kind);
  assert.deepEqual(left(), ["older"]);
});

it("removes at the start what a killed run drew, when the Codex home is in the data folder of the app", async (t) => {
  const { root, left } = await installed(t, DRAWS);

  assert.deepEqual(left(), ["older"]);
  await startedCodex(root, root);
  assert.equal(existsSync(join(root, "home/generated_images")), false);
  assert.ok(existsSync(join(root, "home/skills")));
});
