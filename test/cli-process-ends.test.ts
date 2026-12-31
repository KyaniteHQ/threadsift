import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { errnoCodeOf } from "../src/core/kernel/failure-log.ts";
import { runProcess } from "../src/targets/node/cli-process.ts";
import type { ProcessEnd } from "../src/targets/node/cli-process.ts";
import { inSlot, Slots } from "../src/targets/node/slots.ts";

const MOST_WAITS = 1000;

const STEP_MS = 500;

const REAL_STEP_MS = 30;

const STDOUT_CAP = 1000;

const { setTimeout: realTimeout } = globalThis;

const realPause = () =>
  new Promise<void>((resolve) => {
    realTimeout(resolve, REAL_STEP_MS);
  });

const READY = 'require("node:fs").writeFileSync("ready", String(process.pid));';

const IGNORES_STOP = 'process.on("SIGTERM", () => {});';

const LEAVES_A_HOLDER =
  'require("node:child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 6000)"], { detached: true, stdio: "inherit" }).unref();';

const ENDS_WHEN_TOLD =
  'setInterval(() => { if (require("node:fs").existsSync("go")) { process.stdout.write("done"); process.exit(3); } }, 10);';

const PRINTS_TOO_MUCH_WHEN_TOLD = `setInterval(() => { if (require("node:fs").existsSync("go")) process.stdout.write("x".repeat(${String(STDOUT_CAP + 1)})); }, 10);`;

const EXITED: ProcessEnd = { kind: "exited", code: 3, stdout: "done", stderr: "" };

interface Case {
  readonly script: string;
  readonly end: "abort" | "go";
  readonly expected: ProcessEnd;
}

const RUNNING: Readonly<Record<string, Case>> = {
  "ends by itself": { script: ENDS_WHEN_TOLD, end: "go", expected: EXITED },
  "ends and leaves a process that holds its output": {
    script: LEAVES_A_HOLDER + ENDS_WHEN_TOLD,
    end: "go",
    expected: EXITED,
  },
  "prints more than it may": {
    script: PRINTS_TOO_MUCH_WHEN_TOLD,
    end: "go",
    expected: { kind: "over-cap", stdout: "" },
  },
  "is stopped": { script: ENDS_WHEN_TOLD, end: "abort", expected: { kind: "aborted", stdout: "" } },
  "ignores the request to stop": {
    script: IGNORES_STOP + ENDS_WHEN_TOLD,
    end: "abort",
    expected: { kind: "aborted", stdout: "" },
  },
  "ignores the request and leaves a process that holds its output": {
    script: LEAVES_A_HOLDER + IGNORES_STOP + ENDS_WHEN_TOLD,
    end: "abort",
    expected: { kind: "aborted", stdout: "" },
  },
};

const NOT_STARTED = {
  "whose program is missing": { binary: "/nonexistent/cli", script: "" },
  "whose arguments no process can take": { binary: process.execPath, script: "\0" },
};

function pidIn(folder: string): number | null {
  try {
    return Number(readFileSync(join(folder, "ready"), "utf8")) || null;
  } catch (error) {
    if (errnoCodeOf(error) === "ENOENT") return null;

    throw error;
  }
}

function isAlive(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    if (errnoCodeOf(error) === "ESRCH") return false;

    throw error;
  }
}

async function until(
  what: string,
  happened: () => boolean,
  onWait: () => void = () => {},
): Promise<void> {
  for (let waits = 0; !happened(); waits += 1) {
    if (waits === MOST_WAITS) throw new Error(`${what} never happened`);
    onWait();
    await realPause();
  }
}

const advance = () => {
  vi.advanceTimersByTime(STEP_MS);
};

function started(folder: string, binary: string, script: string) {
  const slots = new Slots(1);
  const stop = new AbortController();
  const seen: Array<ProcessEnd | "slot" | null> = [];
  const childAtSlot: Array<boolean> = [];

  void inSlot(slots, stop.signal, () =>
    runProcess(
      {
        binary,
        args: ["-e", script],
        extraEnv: {},
        cwd: folder,
        stdin: "",
        stdoutCap: STDOUT_CAP,
        keepStdout: true,
      },
      stop.signal,
    ),
  ).then((end) => seen.push(end));

  void slots.acquire(new AbortController().signal).then(() => {
    const pid = pidIn(folder);

    childAtSlot.push(pid !== null && isAlive(pid));

    return seen.push("slot");
  });

  return { stop, seen, childAtSlot };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe.each(Object.entries(RUNNING))("a CLI that %s", (_name, { script, end, expected }) => {
  it("answers how it ended, and gives its slot back once it is gone", async () => {
    await using folder = await mkdtempDisposable(join(tmpdir(), "threadsift-cli-ends-"));
    const { stop, seen, childAtSlot } = started(folder.path, process.execPath, script + READY);

    try {
      await until("the start", () => pidIn(folder.path) !== null);
      assert.deepEqual(seen, [], "a running CLI keeps its slot");

      if (end === "abort") stop.abort();
      else writeFileSync(join(folder.path, "go"), "");

      await until("the end", () => seen.length === 2, advance);
      assert.deepEqual(seen, [expected, "slot"]);
      assert.deepEqual(childAtSlot, [false], "the slot was free while the CLI still ran");
    } finally {
      stop.abort();
      await until("the clean-up", () => seen.length === 2, advance);
    }
  });
});

describe.each(Object.entries(NOT_STARTED))("a CLI %s", (_name, { binary, script }) => {
  it("answers that it did not start, and gives its slot back", async () => {
    await using folder = await mkdtempDisposable(join(tmpdir(), "threadsift-cli-ends-"));
    const { seen } = started(folder.path, binary, script);

    await until("the end", () => seen.length === 2, advance);
    assert.deepEqual(seen, [{ kind: "spawn-failed" }, "slot"]);
  });
});

it("gives the slot back when the work in it fails before a CLI starts", async () => {
  const slots = new Slots(1);
  const { signal } = new AbortController();

  await assert.rejects(
    inSlot(slots, signal, () => Promise.reject(new Error("no folder"))),
    {
      message: "no folder",
    },
  );
  assert.notEqual(await slots.acquire(signal), null);
});
