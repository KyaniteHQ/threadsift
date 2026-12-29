import assert from "node:assert/strict";
import { existsSync, lutimesSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { describe, it } from "vitest";

import {
  EXAMPLES,
  FIRST,
  LATER,
  argumentsOf,
  commandsIn,
  openedTask,
  routedIn,
  scriptOf,
  taskCommandsIn,
  taskFiles,
} from "./bot-script-commands.ts";
import { SCRIPT_WAIT_MS, ScriptFolder } from "./bot-script-run.ts";
import { silent } from "./loopback-server.ts";
import { until } from "./until.ts";

const PAST_EVERY_LIMIT_MS = 8 * 24 * 3_600_000;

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

async function stoppedAtRequest(folder: ScriptFolder, command: string) {
  const server = await silent();

  try {
    const running = folder.launched(argumentsOf(folder, command, server.url), {
      ...envOf(server.url),
      TMPDIR: folder.path,
    });

    if (!routedIn(scriptOf(folder)).has(command)) return await running.ran;

    await until(
      () => running.ended() || server.open() > 0,
      `${command} asked or ended`,
      SCRIPT_WAIT_MS,
    );
    assert.ok(!running.ended(), `${command} ended before it asked the Instance`);
    running.signal("SIGTERM");

    return await running.ran;
  } finally {
    await server.stop();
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

  it("leaves the files of an open task alone, unless it is a task command", async () => {
    const touched = await eachCommand(async (folder, command) => {
      if (taskCommandsIn(scriptOf(folder)).includes(command)) return false;

      openedTask(folder, FIRST);

      const before = taskFiles(folder, FIRST.task);
      await folder.run(argumentsOf(folder, command, UNREACHABLE, LATER), envOf(UNREACHABLE));

      return taskFiles(folder, FIRST.task).join() !== before.join();
    });

    assert.deepEqual(
      touched.filter(({ result }) => result),
      [],
    );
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

  it("removes an unanswered task and a written file a week later, whichever command runs next", async () => {
    const left = await eachCommand(async (folder, command) => {
      const task = ["token", "task.json"].map((name) =>
        join(folder.taskFolder(openedTask(folder, FIRST)), name),
      );
      const old = [...task, folder.tmpFile("part", "first", "txt")];

      age(folder);
      await folder.run(argumentsOf(folder, command, UNREACHABLE, LATER), envOf(UNREACHABLE));

      return old.flatMap((path) => (existsSync(path) ? [path.slice(folder.path.length + 1)] : []));
    });

    assert.deepEqual(
      left.filter(({ command, result }) => command !== "mark" && result.length > 0),
      [],
    );
  });
});
