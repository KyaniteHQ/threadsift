import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { startNewInstance } from "../readme-images/instance.ts";
import { type Resources, resources } from "../readme-images/resources.ts";
import { seeded } from "../readme-images/seeded.ts";
import type { Info } from "./info.ts";

const ROOT = join(import.meta.dirname, "..", "..");

const [infoFile, kind] = process.argv.slice(2);

async function seededInfo(scratch: string, held: Resources): Promise<Info> {
  const { instance, ids } = await seeded(ROOT, scratch, held);
  const separator = instance.cookie.indexOf("=");

  return {
    base: instance.base,
    ids,
    cookie: {
      name: instance.cookie.slice(0, separator),
      value: instance.cookie.slice(separator + 1),
    },
  };
}

if (infoFile === undefined || (kind !== undefined && kind !== "new")) {
  process.stderr.write("usage: node tools/layout-shift/serve.ts <info file> [new]\n");
  process.exit(2);
}

execFileSync("pnpm", ["run", "build"], { cwd: ROOT, stdio: ["ignore", process.stderr, "inherit"] });

const held = resources();

try {
  const scratch = held.own(mkdtempSync(join(tmpdir(), "threadsift-layout-shift-")), (folder) => {
    rmSync(folder, { recursive: true, force: true });

    return Promise.resolve();
  });
  const info: Info =
    kind === "new" ? await startNewInstance(ROOT, scratch, held) : await seededInfo(scratch, held);

  writeFileSync(infoFile, JSON.stringify(info), { mode: 0o600 });
  process.stdout.write(`${info.base}\n`);
  await new Promise<void>((stopped) => {
    process.once("SIGINT", stopped);
    process.once("SIGTERM", stopped);
  });
} finally {
  await held.releaseAll();
}
