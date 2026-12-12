import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { z } from "zod";

import { sqlFiles } from "./upgrade-rehearsal-checks.ts";

const RECOVERY_TIMEOUT_MS = 5000;

const CHILD = join(import.meta.dirname, "upgrade-rehearsal-child.ts");

const APPLIER = join(import.meta.dirname, "upgrade-rehearsal-applier.ts");

export interface Applied {
  readonly name: string;
  readonly ms: number;
  readonly bytesBefore: number;
  readonly bytesAfter: number;
  readonly statements: ReadonlyArray<string>;
}

export interface Prefixes {
  readonly archive: string;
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

export function prefixFolders(archive: string, parent: string): Prefixes {
  const source = join(archive, "migrations");
  const names = sqlFiles(source);

  for (const [index, name] of names.entries()) {
    const folder = join(parent, name);

    mkdirSync(folder, { recursive: true });

    for (const earlier of names.slice(0, index + 1)) {
      copyFileSync(join(source, earlier), join(folder, earlier));
    }
  }

  return { archive, names, folder: (name) => join(parent, name) };
}

export function appliedThrough(file: string, prefixes: Readonly<Prefixes>, name: string): Applied {
  const folder = prefixes.folder(name);
  const bytesBefore = statSync(file).size;
  const result = spawnSync(process.execPath, [APPLIER, prefixes.archive, file, folder], {
    encoding: "utf8",
    env: { PATH: process.env["PATH"] ?? "" },
  });
  const ms = Number(result.stdout.trim());

  if (result.status !== 0 || !Number.isFinite(ms)) {
    throw new Error(
      `the build in ${prefixes.archive} failed on ${name}: ${result.stderr.slice(0, 600)}`,
    );
  }

  return {
    name,
    ms,
    bytesBefore,
    bytesAfter: statSync(file).size,
    statements: statementKinds(readFileSync(join(folder, name), "utf8")),
  };
}

export interface Killed {
  readonly problem: string | null;
  readonly journalLeft: boolean;
  readonly ledger: ReadonlyArray<string>;
}

const LedgerSchema = z.array(z.string());

function nonEmptyJournal(file: string): boolean {
  const journal = `${file}-journal`;

  return existsSync(journal) && statSync(journal).size > 0;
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
  const journalLeft = nonEmptyJournal(file);
  const reported = LedgerSchema.safeParse(JSON.parse(result.stdout.trim() || "null"));
  const ledger = reported.success ? reported.data : [];

  if (result.signal !== "SIGKILL" || !reported.success) {
    return {
      problem: `the child ended with ${String(result.status)} without reaching its kill point: ${result.stderr.slice(-300)}`,
      journalLeft,
      ledger,
    };
  }

  recovered(file);

  return { problem: null, journalLeft, ledger };
}
