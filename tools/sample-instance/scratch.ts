import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { withCleanup } from "../../src/core/kernel/failure-log.ts";
import { resources } from "./resources.ts";
import type { Resources } from "./resources.ts";

const BUILD_MS = 10 * 60_000;

const SIGNAL_EXITS = { SIGINT: 130, SIGTERM: 143 } as const;

export function untilStopped(): Promise<void> {
  return new Promise((stopped) => {
    for (const signal of Object.keys(SIGNAL_EXITS)) {
      process.once(signal, () => {
        stopped();
      });
    }
  });
}

export function buildApp(root: string): void {
  execFileSync("pnpm", ["run", "build:web"], {
    cwd: root,
    stdio: ["ignore", process.stderr, "inherit"],
    timeout: BUILD_MS,
  });
}

export async function inScratch(
  prefix: string,
  work: (scratch: string, held: Resources) => Promise<void>,
): Promise<void> {
  const held = resources();
  let released: Promise<void> | undefined;
  const release = (): Promise<void> => {
    released ??= held.releaseAll();

    return released;
  };

  for (const [signal, code] of Object.entries(SIGNAL_EXITS)) {
    process.on(signal, () => {
      void release().then(() => process.exit(code));
    });
  }

  const worked = async (): Promise<void> => {
    const scratch = held.own(mkdtempSync(join(tmpdir(), prefix)), "scratch folder", (folder) => {
      rmSync(folder, { recursive: true, force: true });

      return Promise.resolve();
    });

    await work(scratch, held);
  };

  await withCleanup({ event: "scratch-not-released", fields: {} }, worked, release);
}
