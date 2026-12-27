import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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

type Example = (folder: ScriptFolder, names: Names, url: string) => ReadonlyArray<string>;

function openedTask(folder: ScriptFolder, { task }: Names, kind = "digest"): string {
  mkdirSync(folder.taskFolder(task), { recursive: true });
  writeFileSync(join(folder.taskFolder(task), "token"), "tst_example");
  writeFileSync(join(folder.taskFolder(task), "task.json"), JSON.stringify({ kind }));

  return String(task);
}

function kept(folder: ScriptFolder, name: string, text: string): string {
  mkdirSync(join(folder.path, "tmp"), { recursive: true });
  writeFileSync(join(folder.path, "tmp", name), text);

  return name;
}

function startedBookmarks(folder: ScriptFolder, { hex }: Names, url: string): string {
  const run = {
    previous: [],
    revision: null,
    legacy: "",
    origin: createHash("sha256").update(url).digest("hex"),
    pages: [["1999999999999999001"]],
    mode: "page",
    stopped: false,
  };

  kept(folder, `.bookmarks-${hex}`, JSON.stringify(run));

  return hex;
}

const EXAMPLES: Readonly<Record<string, Example>> = {
  append: (folder, { hex }) => ["append", kept(folder, `part-${hex}.txt`, "first")],
  "bookmarks-cursor": (_, { hex }) => ["bookmarks-cursor", hex],
  "bookmarks-finish": (folder, names, url) => [
    "bookmarks-finish",
    startedBookmarks(folder, names, url),
  ],
  "bookmarks-send": (folder) => [
    "bookmarks-send",
    folder.tmpFile("ids", '{"ids":["1999999999999999001"]}'),
  ],
  check: () => ["check"],
  forget: (_, { hex }) => ["forget", hex],
  mark: () => ["mark"],
  notice: () => ["notice"],
  "same-address": (folder) => [
    "same-address",
    folder.tmpFile("address", "https://first.test", "txt"),
  ],
  save: (folder) => ["save", folder.tmpFile("link", "https://first.test/a", "txt")],
  search: (folder) => ["search", folder.tmpFile("query", "sqlite", "txt")],
  "skill-saved": () => ["skill-saved", "bot-v15"],
  "skill-staged": () => ["skill-staged"],
  "task-answer": (folder, names) => [
    "task-answer",
    openedTask(folder, names),
    folder.tmpFile("answer", "{}"),
  ],
  "task-error": (folder, names) => ["task-error", openedTask(folder, names), "no-answer"],
  "task-intake": (folder, names) => [
    "task-answer",
    openedTask(folder, names, "x_intake"),
    folder.tmpFile("answer", "{}"),
  ],
  "task-open": (folder, { task }) => [
    "task-open",
    folder.event(
      JSON.stringify({ taskId: task + 1, kind: "digest", callbackToken: "tst_example" }),
    ),
  ],
  topics: (_, { hex }) => ["topics", hex],
  update: (folder) => {
    writeFileSync(join(folder.path, "VERSION"), "bot-v15\n");

    return ["update", "report"];
  },
  write: (_, { hex }) => ["write", `whole-${hex}.txt`],
};

const LOCAL_OUTPUT: Readonly<Record<string, RegExp>> = {
  append: /^ok\n$/u,
  forget: /^ok\n$/u,
  mark: /^TS_[0-9a-f]{32}\n$/u,
  notice: /^none\n$/u,
  "same-address": /^differs\n$/u,
  "skill-saved": /^none\n$/u,
  "skill-staged": /^none\n$/u,
  write: /^ok\n$/u,
};

const CHOICE = /^(?<before>route_of\(\) \{\n)?(?<indent> *)case "\$(?<of>command|1)" in\n/gmu;

function labelsIn(script: string, ofRoutes: boolean): ReadonlyArray<string> {
  return [...script.matchAll(CHOICE)].flatMap(({ 0: opening, index, groups }) => {
    const { before, indent = "", of } = groups ?? {};

    if (ofRoutes ? before === undefined : of !== "command") return [];

    const [block = ""] = script.slice(index + opening.length).split(`\n${indent}esac`);
    const labels = [...block.matchAll(/^(?<at> *)(?<names>[a-z-]+(?:\|[a-z-]+)*)\)/gmu)].flatMap(
      ({ groups: label }) =>
        label?.["at"] === `${indent}  ` ? (label["names"] ?? "").split("|") : [],
    );

    assert.notDeepEqual(labels, [], `no command found in ${opening}`);

    return labels;
  });
}

const routedIn = (script: string) => new Set(labelsIn(script, true));

function commandsIn(script: string): ReadonlyArray<string> {
  const compared = Array.from(
    script.matchAll(/"\$command" [!=]= (?<name>[a-z-]+)/gu),
    ({ groups }) => groups?.["name"] ?? "",
  );

  return [...new Set([...compared, ...labelsIn(script, false), ...routedIn(script)])].toSorted();
}

const scriptOf = (folder: ScriptFolder) => readFileSync(join(folder.path, "threadsift.sh"), "utf8");

function argumentsOf(
  folder: ScriptFolder,
  command: string,
  url: string,
  names = FIRST,
): ReadonlyArray<string> {
  const example = EXAMPLES[command];

  assert.ok(example, `give the command ${command} of threadsift.sh an example in this file`);

  return example(folder, names, url);
}

const envOf = (url: string) => ({ THREADSIFT_URL: url, THREADSIFT_AGENT_TOKEN: "synthetic-agent" });

const UNREACHABLE = "http://127.0.0.1:1";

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
      commandsIn(scriptOf(listing)).map(async (command) => ({
        command,
        result: await inFolder((folder) => run(folder, command)),
      })),
    ),
  );

async function stoppedAtRequest(
  folder: ScriptFolder,
  command: string,
  names = FIRST,
  signal: NodeJS.Signals = "SIGTERM",
) {
  const server = await silent();
  const scratch = new ScriptFolder();

  try {
    const running = folder.launched(argumentsOf(folder, command, server.url, names), {
      ...envOf(server.url),
      TMPDIR: scratch.path,
    });

    if (!routedIn(scriptOf(folder)).has(command)) return await running.ran;

    await until(() => running.ended() || server.open() > 0, `${command} asked or ended`);
    assert.ok(!running.ended(), `${command} ended before it asked the Instance`);
    running.signal(signal);
    if (signal === "SIGKILL") await server.stop();

    return await running.ran;
  } finally {
    await server.stop();
    scratch.remove();
  }
}

const STEPS_BEFORE_THE_WORD = [4, 6, 8];
const ONE_LINE = /^\S[^\n]*\n$/u;
const COUNT_STEPS = `unset BASH_ENV
exec > "$PRINTED"
step=0
set -T
trap '[[ $BASHPID != "$$" || -s $PRINTED ]] || {
  step=$((step + 1))
  echo "$step" > "$PRINTED.steps"
  [[ $step != "$STOP_AT" ]] || kill -TERM "$$"
}' DEBUG
`;

const stoppedAtStep = (command: string, stopAt: number) =>
  inFolder(async (folder) => {
    const printed = join(folder.path, "printed");
    const counter = join(folder.path, "count-steps");

    writeFileSync(counter, COUNT_STEPS);
    await folder.run(argumentsOf(folder, command, UNREACHABLE), {
      ...envOf(UNREACHABLE),
      BASH_ENV: counter,
      PRINTED: printed,
      STOP_AT: String(stopAt),
    });

    return {
      output: readFileSync(printed, "utf8"),
      steps: Number(readFileSync(`${printed}.steps`, "utf8")),
    };
  });

async function outputsOf(folder: ScriptFolder, command: string): Promise<ReadonlyArray<string>> {
  const whole = await stoppedAtStep(command, 0);
  const stopped = await Promise.all(
    STEPS_BEFORE_THE_WORD.map((before) => stoppedAtStep(command, whole.steps - before)),
  );
  const withoutItsFiles = await inFolder((bare) =>
    bare.run(argumentsOf(folder, command, UNREACHABLE), envOf(UNREACHABLE)),
  );

  return [whole, ...stopped, withoutItsFiles].map(({ output }) => output);
}

const pathsIn = (folder: ScriptFolder) =>
  readdirSync(folder.path, { recursive: true, encoding: "utf8" });

async function leaveBehind(world: ScriptWorld, folder: ScriptFolder, names: Names) {
  await eachCommand(async (own, command) => {
    await stoppedAtRequest(own, command, names, "SIGKILL");
    await own.run(argumentsOf(own, command, world.address, names), world.env());
    cpSync(own.path, folder.path, { recursive: true });
  });
}

function age(folder: ScriptFolder) {
  const past = new Date(Date.now() - PAST_EVERY_LIMIT_MS);

  for (const path of pathsIn(folder)) lutimesSync(join(folder.path, path), past, past);
}

describe("every command of the bot script keeps the promises its skill relies on", () => {
  it("has an example here for each command that the script knows", () => {
    assert.deepEqual(
      commandsIn(`route_of() {
  case "$1" in
    pins)
      method=GET
      ;;
    pin-send|pin-drop) method=POST ;;
    *) return 1 ;;
  esac
}
[[ "$command" != pin ]] || {
  exit 0
}
case "$command" in
  unpin)
    case "$first" in
      all) exit 0 ;;
    esac
    ;;
esac`),
      ["pin", "pin-drop", "pin-send", "pins", "unpin"],
    );

    return inFolder((folder) => {
      assert.deepEqual(commandsIn(scriptOf(folder)), Object.keys(EXAMPLES).toSorted());

      return Promise.resolve();
    });
  });

  it("prints one status word when it is stopped while it waits for the Instance", async () => {
    const stopped = await eachCommand(async (folder, command) => {
      const { output, code } = await stoppedAtRequest(folder, command);
      const local = LOCAL_OUTPUT[command];

      return local === undefined
        ? output === "failed\n" && code === 143
        : local.test(output) && code === 0;
    });

    assert.deepEqual(
      stopped.flatMap(({ command, result }) => (result ? [] : [command])),
      [],
    );
  });

  it("prints one line when it runs without its files and when it is stopped at any step before its answer", async () => {
    const outputs = await eachCommand(outputsOf);

    assert.deepEqual(
      outputs.filter(({ result }) => !result.every((output) => ONE_LINE.test(output))),
      [],
    );
  });

  it("answers the same with closed standard input as with empty standard input", async () => {
    const answers = await eachCommand(async (folder, command) => {
      const env = envOf(UNREACHABLE);
      const closed = await folder.runWithClosedStdin(
        argumentsOf(folder, command, UNREACHABLE),
        env,
      );
      const empty = await inFolder((other) =>
        other.run(argumentsOf(other, command, UNREACHABLE), env),
      );

      return [closed, empty].map(
        ({ output, code }) => `${output.replace(/[0-9a-f]{32}/u, "")}${String(code)}`,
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

    await leaveBehind(world, world.folder, FIRST);

    const again = await inFolder(async (folder) => {
      await leaveBehind(world, folder, LATER);

      return new Set(pathsIn(folder));
    });

    for (const [place, name] of ["", "token", "task.json"].entries()) {
      const partial = world.folder.taskFolder(PARTIAL_TASKS + place);

      mkdirSync(partial);
      if (name !== "") writeFileSync(join(partial, name), "{}");
    }

    const ofOneRun = pathsIn(world.folder).filter((path) => !again.has(path));

    assert.ok(ofOneRun.some((path) => path.startsWith("tasks/")));

    const left = await eachCommand(async (folder, command) => {
      cpSync(world.folder.path, folder.path, { recursive: true });

      for (const names of [LATER, LATER]) {
        age(folder);
        await folder.run(argumentsOf(folder, command, UNREACHABLE, names), envOf(UNREACHABLE));
      }

      return ofOneRun.filter((path) => existsSync(join(folder.path, path)));
    });

    assert.deepEqual(
      left.filter(({ command, result }) => command !== "mark" && result.length > 0),
      [],
    );
  });
});
