import { rmSync } from "node:fs";

export function removeFolder(folder: string): void {
  try {
    rmSync(folder, { recursive: true, force: true });
  } catch (cause) {
    console.error(`${folder} was not removed: ${String(cause)}`);
    process.exitCode = 1;
  }
}
