import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { prefixFolders } from "./upgrade-rehearsal-apply.ts";
import type { Prefixes } from "./upgrade-rehearsal-apply.ts";
import { schemaBuiltFrom } from "./upgrade-rehearsal-checks.ts";
import type { Context } from "./upgrade-rehearsal-journal.ts";
import { startRuntime } from "./upgrade-rehearsal-runtime.ts";
import type { Runtime } from "./upgrade-rehearsal-runtime.ts";

const BUSY_TIMEOUT_MS = 5000;

export const BASELINE_LEDGER_STATEMENTS = [
  "UPDATE d1_migrations SET name = '0000_baseline.sql' WHERE name = '0028_x_reader_grok_cli_removed.sql';",
  "DELETE FROM d1_migrations WHERE name <> '0000_baseline.sql';",
];

export const BASELINE_LEDGER_SQL = `${BASELINE_LEDGER_STATEMENTS.join("\n")}\n`;

export interface Lab {
  readonly dir: string;
  readonly data: string;
  readonly db: string;
  readonly pre: Prefixes;
  readonly candidate: Prefixes;
  readonly oldFolder: string;
  readonly oldSchema: string;
  readonly preSchema: string;
  readonly baselineSchema: string;
  readonly finalSchema: string;
}

export function labFor(ctx: Readonly<Context>, kind: string): Lab {
  const dir = join(ctx.work, kind);
  const oldFolder = join(ctx.archives.old, "migrations");
  const pre = prefixFolders(ctx.archives.pre, join(dir, "prefix-pre"));
  const candidate = prefixFolders(ctx.archives.candidate, join(dir, "prefix-candidate"));
  const names = candidate.names;
  const baseline = names[0] ?? "";
  const last = names.at(-1) ?? "";

  mkdirSync(join(dir, "data"), { recursive: true });

  return {
    dir,
    data: join(dir, "data"),
    db: join(dir, "data", "threadsift.db"),
    pre,
    candidate,
    oldFolder,
    oldSchema: schemaBuiltFrom(oldFolder),
    preSchema: schemaBuiltFrom(join(ctx.archives.pre, "migrations")),
    baselineSchema: schemaBuiltFrom(candidate.folder(baseline)),
    finalSchema: schemaBuiltFrom(candidate.folder(last)),
  };
}

export function runSql(file: string, sql: string): void {
  const sqlite = new DatabaseSync(file, { timeout: BUSY_TIMEOUT_MS });

  try {
    sqlite.exec("PRAGMA foreign_keys = ON");
    sqlite.exec(sql);
  } finally {
    sqlite.close();
  }
}

export function runInTransaction(file: string, sql: string): void {
  runSql(file, `BEGIN;\n${sql}COMMIT;`);
}

export function backedUp(source: string, target: string): string {
  const sqlite = new DatabaseSync(source, { readOnly: true });

  try {
    sqlite.prepare("VACUUM INTO ?").run(target);
  } finally {
    sqlite.close();
  }

  return target;
}

export function inFolder(file: string, folder: string): string {
  mkdirSync(folder, { recursive: true });
  copyFileSync(file, join(folder, "threadsift.db"));

  return folder;
}

export async function onCopy(
  ctx: Readonly<Context>,
  archive: string,
  file: string,
  work: (runtime: Readonly<Runtime>) => Promise<string>,
): Promise<string> {
  const folder = inFolder(file, join(ctx.work, "boots", crypto.randomUUID()));
  const runtime = await startRuntime(archive, folder);

  try {
    return await work(runtime);
  } finally {
    await runtime.stop("SIGTERM");
    rmSync(folder, { recursive: true, force: true });
  }
}
