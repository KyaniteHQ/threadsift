import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { openDatabase } from "../src/targets/node/database.ts";
import { sqlFiles } from "./upgrade-rehearsal-checks.ts";

const RECOVERY_TIMEOUT_MS = 5000;

const CHILD = join(import.meta.dirname, "upgrade-rehearsal-child.ts");

export interface Applied {
  readonly name: string;
  readonly ms: number;
  readonly bytesBefore: number;
  readonly bytesAfter: number;
  readonly statements: ReadonlyArray<string>;
}

export interface Prefixes {
  readonly names: ReadonlyArray<string>;
  readonly folder: (name: string) => string;
}

function statementKinds(sql: string): ReadonlyArray<string> {
  const kinds = new Map<string, number>();

  for (const statement of sql.split("--> statement-breakpoint")) {
    const kind =
      /^\s*(CREATE (?:UNIQUE )?INDEX|CREATE TABLE|CREATE TRIGGER|DROP TABLE|DROP INDEX|ALTER TABLE|INSERT INTO|UPDATE|DELETE|PRAGMA)/iu
        .exec(statement)?.[1]
        ?.toUpperCase();

    if (kind !== undefined) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }

  return [...kinds].map(([kind, tally]) => `${String(tally)} ${kind}`);
}

export function prefixFolders(source: string, parent: string): Prefixes {
  const names = sqlFiles(source);

  for (const [index, name] of names.entries()) {
    const folder = join(parent, name);

    mkdirSync(folder, { recursive: true });

    for (const earlier of names.slice(0, index + 1)) {
      copyFileSync(join(source, earlier), join(folder, earlier));
    }
  }

  return { names, folder: (name) => join(parent, name) };
}

export function appliedThrough(file: string, folder: string, name: string): Applied {
  const bytesBefore = statSync(file).size;
  const started = performance.now();

  openDatabase(file, folder).close();

  return {
    name,
    ms: performance.now() - started,
    bytesBefore,
    bytesAfter: statSync(file).size,
    statements: statementKinds(readFileSync(join(folder, name), "utf8")),
  };
}

export interface Killed {
  readonly problem: string | null;
  readonly hotJournal: boolean;
}

function recovered(file: string): void {
  const sqlite = new DatabaseSync(file, { timeout: RECOVERY_TIMEOUT_MS });

  try {
    sqlite.prepare("SELECT count(*) FROM sqlite_master").get();
  } finally {
    sqlite.close();
  }
}

export function killedMidMigration(
  file: string,
  migration: string,
  statements: number,
  ledgerName?: string,
): Killed {
  const childArguments = [CHILD, file, migration, String(statements)];
  const result = spawnSync(
    process.execPath,
    ledgerName === undefined ? childArguments : [...childArguments, ledgerName],
    {
      encoding: "utf8",
      env: { PATH: process.env["PATH"] ?? "" },
    },
  );
  const hotJournal = existsSync(`${file}-journal`);

  if (result.signal !== "SIGKILL") {
    return {
      problem: `the child ended with ${String(result.status)}: ${result.stderr.slice(-300)}`,
      hotJournal,
    };
  }

  recovered(file);

  return { problem: null, hotJournal };
}
