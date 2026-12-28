import { rmSync } from "node:fs";

const EVERYTHING = { recursive: true, force: true } as const;

export function removeFolder(folder: string): void {
  try {
    rmSync(folder, EVERYTHING);
  } catch (cause) {
    process.exitCode ??= 1;
    console.error(`${folder} was not removed: ${String(cause)}`);
  }
}

export function withFolder<Result>(folder: string, work: () => Result): Result {
  let result: Result;

  try {
    result = work();
  } catch (error) {
    removeFolder(folder);

    throw error;
  }

  rmSync(folder, EVERYTHING);

  return result;
}
