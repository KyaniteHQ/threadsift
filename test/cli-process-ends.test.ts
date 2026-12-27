import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { runProcess } from "../src/targets/node/cli-process.ts";
import { inSlot, Slots } from "../src/targets/node/slots.ts";

const LONGEST_END_MS = 15_000;

const STEP_MS = 500;

const REAL_STEP_MS = 30;

const { setTimeout: realTimeout } = globalThis;

const realPause = () =>
  new Promise<void>((resolve) => {
    realTimeout(resolve, REAL_STEP_MS);
  });

const READY = 'require("node:fs").writeFileSync("ready", "");';

const IGNORES_STOP = 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);';

const LEAVES_A_HOLDER =
  'require("node:child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 6000)"], { detached: true, stdio: "inherit" }).unref();';

const CHILDREN = {
  "ends by itself": READY,
  "ignores the request to stop": `${IGNORES_STOP}${READY}`,
  "leaves a process that holds its output": `${LEAVES_A_HOLDER}${READY}`,
  "ignores the request and leaves such a process": `${LEAVES_A_HOLDER}${IGNORES_STOP}${READY}`,
  "cannot be started": "\0",
};

async function until(happened: () => boolean, onWait: () => void): Promise<boolean> {
  for (let waited = 0; waited <= LONGEST_END_MS; waited += STEP_MS) {
    if (happened()) return true;

    onWait();
    await realPause();
  }

  return happened();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe.each(Object.entries(CHILDREN))("a CLI that %s", (_name, script) => {
  it("answers and gives its slot back soon after it is stopped", async () => {
    await using folder = await mkdtempDisposable(join(tmpdir(), "threadsift-cli-ends-"));
    const slots = new Slots(1);
    const stop = new AbortController();
    const seen: Array<string> = [];

    void inSlot(slots, stop.signal, () =>
      runProcess(
        {
          binary: process.execPath,
          args: ["-e", script],
          extraEnv: {},
          cwd: folder.path,
          stdin: "",
          stdoutCap: 1000,
          keepStdout: true,
        },
        stop.signal,
      ),
    ).then(() => seen.push("answer"));
    await realPause();

    if (script !== CHILDREN["cannot be started"]) {
      assert.ok(
        await until(
          () => existsSync(join(folder.path, "ready")),
          () => {},
        ),
      );
    }

    stop.abort();
    void slots.acquire(new AbortController().signal).then(() => seen.push("slot"));

    await until(
      () => seen.length === 2,
      () => {
        vi.advanceTimersByTime(STEP_MS);
      },
    );
    assert.deepEqual(seen.toSorted(), ["answer", "slot"]);
  });
});
