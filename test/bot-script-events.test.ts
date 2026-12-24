import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";

import { ScriptFolder } from "./bot-script-run.ts";
import { ScriptWorld } from "./bot-script-world.ts";

const HOSTILE_EVENTS = [
  '{"taskId":"$(touch pwned)","kind":"digest","callbackToken":"tst_abc"}',
  '{"taskId":"1","kind":"digest","callbackToken":"tst_a\'b"}',
  String.raw`{"taskId":"1","kind":"digest","callbackToken":"tst_a\nb"}`,
  '{"taskId":"../../escape","kind":"digest","callbackToken":"tst_abc"}',
  String.raw`{"taskId":"1\n2","kind":"digest","callbackToken":"tst_abc"}`,
  '{"taskId":"1","kind":"digest; touch pwned","callbackToken":"tst_abc"}',
  '{"taskId":"1","kind":"`touch pwned`","callbackToken":"tst_abc"}',
  '{"taskId":1.5,"kind":"digest","callbackToken":"tst_abc"}',
  '{"taskId":true,"kind":"digest","callbackToken":"tst_abc"}',
  '{"taskId":12345678901234567,"kind":"digest","callbackToken":"tst_abc"}',
  '{"taskId":"016","kind":"digest","callbackToken":"tst_abc"}',
  '{"taskId":0,"kind":"digest","callbackToken":"tst_abc"}',
  JSON.stringify({ taskId: 1, kind: "digest", callbackToken: "x".repeat(65) }),
  '["taskId"]',
  "not json",
  "",
];

const RELEASED = {
  "CHANGELOG.md": "bot/CHANGELOG.md",
  "SKILL.md": "bot/skills/threadsift/SKILL.md",
  "setup.md": "bot/setup.md",
  "threadsift-bookmarks.md": "bot/routines/threadsift-bookmarks.md",
  "threadsift-webhook.md": "bot/routines/threadsift-webhook.md",
  "threadsift.sh": "bot/scripts/threadsift.sh",
  "update.md": "bot/update.md",
};

const CURL = [
  "#!/usr/bin/env bash",
  "for url; do :; done",
  'while [[ "$1" != --output ]]; do shift; done',
  "file=$SERVED/install.json",
  'case "$url" in */bot-v15/*) file=$SERVED/$(printf %s "$url" | sed "s|.*/bot-v15/||") ;; esac',
  'cp -- "$file" "$2" && printf 200',
].join("\n");

const INSTALLED = {
  "CHANGELOG.md": "CHANGELOG.md",
  "SKILL.md": "skill/SKILL.md",
  "setup.md": "setup.md",
  "threadsift-bookmarks.md": "routines/threadsift-bookmarks.md",
  "threadsift-webhook.md": "routines/threadsift-webhook.md",
  "threadsift.sh": "threadsift.sh",
  "update.md": "update.md",
};

function installedIn(folder: string) {
  return Object.values(INSTALLED).map((path) => {
    const file = join(folder, path);

    return existsSync(file) ? readFileSync(file, "utf8") : null;
  });
}

function served(folder: string) {
  const sums = Object.entries(RELEASED).map(([name, path]) => {
    const file = join(folder, path);
    const text = `${name} of bot-v15\n`;

    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);

    return `${createHash("sha256").update(text).digest("hex")}  ${name}\n`;
  });
  const manifest = sums.join("");

  writeFileSync(join(folder, "bot", "RELEASE.sha256"), manifest);
  writeFileSync(
    join(folder, "install.json"),
    JSON.stringify({
      expected: {
        tag: "bot-v15",
        manifestSha256: createHash("sha256").update(manifest).digest("hex"),
      },
      autoInstall: false,
    }),
  );
  writeFileSync(join(folder, "curl"), CURL, { mode: 0o755 });
}

describe("the script updates itself only with files that match the release checksums", () => {
  it("refuses a release with one changed file and installs none of it", async (t) => {
    const script = new ScriptFolder();
    const release = mkdtempSync(join(tmpdir(), "threadsift-served-"));

    t.after(() => {
      script.remove();
      rmSync(release, { recursive: true });
    });
    served(release);
    writeFileSync(join(script.path, "VERSION"), "bot-v14\n");

    const earlier = installedIn(script.path);
    const update = async () =>
      (
        await script.run(["update"], {
          PATH: `${release}:${process.env["PATH"] ?? ""}`,
          SERVED: release,
          THREADSIFT_URL: "https://instance.test",
          THREADSIFT_AGENT_TOKEN: "synthetic-agent",
        })
      ).word;

    writeFileSync(join(release, "bot", "update.md"), "changed after the release\n");
    assert.equal(await update(), "refused bot-v15");
    assert.deepEqual(installedIn(script.path), earlier);
    assert.equal(readFileSync(join(script.path, "VERSION"), "utf8"), "bot-v14\n");

    served(release);
    assert.equal(await update(), "installed bot-v15");
    assert.deepEqual(
      installedIn(script.path),
      Object.keys(INSTALLED).map((name) => `${name} of bot-v15\n`),
    );
    assert.equal(readFileSync(join(script.path, "VERSION"), "utf8"), "bot-v15\n");
  });
});

describe("the script takes a webhook event only as a file it parses itself, and no value of it becomes a shell word or a path", () => {
  let world: ScriptWorld;

  const run = async (args: ReadonlyArray<string>, env = world.env()) =>
    (await world.folder.run(args, env)).word;

  before(async () => {
    world = await ScriptWorld.start();
  });

  after(() => world.close());

  it("answers bad-input for an event whose fields hold shell syntax, quotes, newlines, a path or a task id with a leading zero, and creates nothing outside the folders of tasks", async () => {
    const words = await Promise.all(
      HOSTILE_EVENTS.map((body) => run(["task-open", world.folder.event(body)])),
    );

    assert.deepEqual(new Set(words), new Set(["bad-input"]));
    assert.deepEqual(
      world.folder.tree().filter((entry) => !entry.startsWith("tmp")),
      ["state", "tasks", "threadsift.sh"],
    );
    assert.equal(world.folder.tree().filter((entry) => entry.startsWith("tmp/event")).length, 0);
    assert.equal(existsSync(join(world.folder.path, "pwned")), false);
  });

  it("answers ping for the connection test of Threadsift and bad-input for an event file outside ~/threadsift/tmp, which stays where it is", async () => {
    const outside = mkdtempSync(join(tmpdir(), "threadsift-outside-"));
    const file = join(outside, "event.json");

    writeFileSync(file, '{"taskId":1,"kind":"digest","callbackToken":"tst_abc"}');

    try {
      assert.equal(await run(["task-open", world.folder.event('{"kind":"ping"}')]), "ping");
      assert.equal(await run(["task-open", file]), "bad-input");
      assert.equal(
        await run(["task-open", join(world.folder.path, "tmp", "..", "tasks")]),
        "bad-input",
      );
      assert.equal(existsSync(file), true);
    } finally {
      rmSync(outside, { recursive: true });
    }
  });

  it("answers bad-input for a file argument outside the task folder and ~/threadsift/tmp, or a link or query that is not one line", async () => {
    const outside = mkdtempSync(join(tmpdir(), "threadsift-outside-"));
    const file = join(outside, "link.txt");

    writeFileSync(file, "https://example.com/outside");

    try {
      assert.equal(await run(["save", file]), "bad-input");
      assert.equal(await run(["search", file]), "bad-input");
      assert.equal(await run(["task-answer", "1", file]), "bad-input");
    } finally {
      rmSync(outside, { recursive: true });
    }

    assert.equal(
      await run([
        "save",
        world.folder.tmpFile("two", "https://a.example/\nhttps://b.example/", "txt"),
      ]),
      "bad-input",
    );
    assert.match(
      await run(["save", world.folder.tmpFile("quote", "https://first.test/it's", "txt")]),
      /^ok /u,
    );
    assert.equal(
      await run(["save", world.folder.tmpFile("scheme", "javascript:alert(1)", "txt")]),
      "bad-input",
    );
    assert.equal(
      await run(["search", world.folder.tmpFile("two-lines", "a\nb", "txt")]),
      "bad-input",
    );
  });
});
