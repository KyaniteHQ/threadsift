import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { z } from "zod";

import type { openDatabase as OpenDatabase } from "../src/targets/node/database.ts";

const [archive, file, folder] = process.argv.slice(2);

if (archive === undefined || file === undefined || folder === undefined) {
  throw new Error("Usage: upgrade-rehearsal-applier.ts <archive> <database> <migrations folder>");
}

const Loaded = z.looseObject({
  openDatabase: z.custom<typeof OpenDatabase>((value) => value !== undefined),
});
const { openDatabase } = Loaded.parse(
  await import(pathToFileURL(join(archive, "src", "targets", "node", "database.ts")).href),
);
const started = performance.now();

try {
  openDatabase(file, folder).close();
  process.stdout.write(`${String(performance.now() - started)}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : "the migration failed"}\n`);
  process.exitCode = 1;
}
