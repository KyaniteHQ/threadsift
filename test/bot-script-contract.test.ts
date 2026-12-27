import assert from "node:assert/strict";
import {
  cpSync,
  existsSync,
  lutimesSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { describe, it } from "vitest";

import { ScriptFolder, until } from "./bot-script-run.ts";
import { ScriptWorld } from "./bot-script-world.ts";
import { silent } from "./loopback-server.ts";

interface Names {
  readonly hex: string;
  readonly task: number;
}

const FIRST: Names = { hex: "0123456789abcdef0123456789abcdef", task: 7 };
const LATER: Names = { hex: "fedcba9876543210fedcba9876543210", task: 9 };
const PARTIAL_TASKS = 100;
const PAST_EVERY_LIMIT_MS = 8 * 24 * 3_600_000;

type Example = (folder: ScriptFolder, names: Names) => ReadonlyArray<string>;

const link = (folder: ScriptFolder) => folder.tmpFile("link", "https://first.test/a", "txt");

function openedTask(folder: ScriptFolder, { task }: Names): string {
  mkdirSync(folder.taskFolder(task), { recursive: true });
  writeFileSync(join(folder.taskFolder(task), "token"), "tst_example");
  writeFileSync(join(folder.taskFolder(task), "task.json"), "{}");

  return String(task);
}

const EXAMPLES: Readonly<Record<string, Example>> = {
  append: (_, { hex }) => [`part-${hex}.txt`],
  "bookmarks-cursor": (_, { hex }) => [hex],
  "bookmarks-finish": (_, { hex }) => [hex],
  "bookmarks-send": (folder) => [folder.tmpFile("ids", '{"ids":["1999999999999999001"]}')],
  check: () => [],
  forget: (_, { hex }) => [hex],
  mark: () => [],
  notice: () => [],
  "same-address": (folder) => [folder.tmpFile("address", "https://first.test", "txt")],
  save: (folder) => [link(folder)],
  search: (folder) => [folder.tmpFile("query", "sqlite", "txt")],
  "skill-saved": () => ["bot-v15"],
  "skill-staged": () => [],
  "task-answer": (folder, names) => [openedTask(folder, names), folder.tmpFile("answer", "{}")],
  "task-error": (folder, names) => [openedTask(folder, names), "no-answer"],
  "task-intake": (folder, names) => [openedTask(folder, names), folder.tmpFile("answer", "{}")],
  "task-open": (folder, { task }) => [
    folder.event(
      JSON.stringify({ taskId: task + 1, kind: "digest", callbackToken: "tst_example" }),
    ),
  ],
  topics: (_, { hex }) => [hex],
  update: () => [],
  write: (_, { hex }) => [`whole-${hex}.txt`],
};

function commandsOf(folder: ScriptFolder): ReadonlyArray<string> {
  const script = readFileSync(join(folder.path, "threadsift.sh"), "utf8");
  const listed = script.matchAll(/^ +([a-z-]+)\) .*(?:method=|exit 0 ;;)/gmu);
  const first = script.matchAll(/^\[\[ "\$command" != ([a-z-]+) \]\] \|\| \{.*exit 0; \}$/gmu);

  return [...new Set([...listed, ...first].map(([, name = ""]) => name))];
}

function argumentsOf(folder: ScriptFolder, command: string, names = FIRST): ReadonlyArray<string> {
  const example = EXAMPLES[command];

  assert.ok(example, `give the command ${command} of threadsift.sh an example in this file`);

  return [command, ...example(folder, names)];
}

const envOf = (url: string) => ({ THREADSIFT_URL: url, THREADSIFT_AGENT_TOKEN: "synthetic-agent" });

const UNREACHABLE = envOf("http://127.0.0.1:1");

async function inFolder<Result>(run: (folder: ScriptFolder) => Promise<Result>): Promise<Result> {
  const folder = new ScriptFolder();

  try {
    return await run(folder);
  } finally {
    folder.remove();
  }
}

const eachCommand = <Result>(run: (folder: ScriptFolder, command: string) => Promise<Result>) =>
  inFolder((listing) =>
    Promise.all(
      commandsOf(listing).map(async (command) => ({
        command,
        result: await inFolder((folder) => run(folder, command)),
      })),
    ),
  );

async function stoppedAtRequest(folder: ScriptFolder, command: string, signal: NodeJS.Signals) {
  const server = await silent();

  try {
    const running = folder.launched(argumentsOf(folder, command), {
      ...envOf(server.url),
      TMPDIR: folder.path,
    });

    await until(() => running.ended() || server.open() > 0, `${command} asked or ended`);
    running.signal(signal);
    if (signal === "SIGKILL") await server.stop();

    return await running.ran;
  } finally {
    await server.stop();
  }
}

const KEPT_FOLDERS = ["tmp", "tasks"];

const keptIn = (folder: ScriptFolder) =>
  KEPT_FOLDERS.flatMap((name) => {
    const path = join(folder.path, name);

    return existsSync(path)
      ? readdirSync(path, { recursive: true, encoding: "utf8" }).map((entry) => join(path, entry))
      : [];
  });

function copyKept(from: ScriptFolder, to: ScriptFolder) {
  for (const name of KEPT_FOLDERS) {
    const source = join(from.path, name);

    if (existsSync(source)) cpSync(source, join(to.path, name), { recursive: true });
  }
}

function aged(paths: ReadonlyArray<string>) {
  const past = new Date(Date.now() - PAST_EVERY_LIMIT_MS);

  for (const path of paths) lutimesSync(path, past, past);
}

describe("every command of the bot script keeps the promises its skill relies on", () => {
  it("prints one status word when it is stopped while it waits for the Instance", async () => {
    const stopped = await eachCommand((folder, command) =>
      stoppedAtRequest(folder, command, "SIGTERM"),
    );

    assert.deepEqual(
      stopped
        .filter(({ result }) => !/^\S[^\n]*$/u.test(result.word))
        .map(({ command }) => command),
      [],
    );
  });

  it("answers the same with closed standard input as with empty standard input", async () => {
    const answers = await eachCommand(async (folder, command) => {
      const closed = await folder.runWithClosedStdin(argumentsOf(folder, command), UNREACHABLE);
      const empty = await inFolder((other) => other.run(argumentsOf(other, command), UNREACHABLE));

      return [closed, empty].map(
        ({ word, code }) => `${word.replace(/[0-9a-f]{32}$/u, "")} ${String(code)}`,
      );
    });

    assert.deepEqual(
      answers.filter(({ result: [closed, empty] }) => closed !== empty),
      [],
    );
  });

  it("removes what an unanswered task and a killed run left behind, a week later, whichever command runs next", async (t) => {
    const world = await ScriptWorld.start();

    t.onTestFinished(() => world.close());
    assert.match(await world.opened(await world.result(), "related_pick"), /^ok /u);

    await eachCommand(async (folder, command) => {
      await stoppedAtRequest(folder, command, "SIGKILL");
      copyKept(folder, world.folder);
    });

    const tasks = readdirSync(join(world.folder.path, "tasks"));

    for (const [place, name] of ["", "token", "task.json"].entries()) {
      const partial = world.folder.taskFolder(PARTIAL_TASKS + place);

      mkdirSync(partial);
      if (name !== "") writeFileSync(join(partial, name), "{}");
    }
    assert.notDeepEqual(tasks, []);

    const left = await eachCommand(async (folder, command) => {
      copyKept(world.folder, folder);

      const old = keptIn(folder);

      for (const from of [old, keptIn(folder)]) {
        aged(from.filter((path) => existsSync(path)));
        await folder.run(argumentsOf(folder, command, LATER), UNREACHABLE);
      }

      return old.filter((path) => existsSync(path)).map((path) => path.slice(folder.path.length));
    });

    assert.deepEqual(
      left.filter(({ command, result }) => command !== "mark" && result.length > 0),
      [],
    );
  });
});
