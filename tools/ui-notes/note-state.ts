import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { z } from "zod";

import { errnoCodeOf } from "../../src/core/kernel/failure-log.ts";

const STATE_DIR = join(homedir(), ".local", "state", "threadsift");

const CLOSED_NAME = "ui-notes-closed.json";

const LINK_NAME = "ui-notes-link";

const IdsSchema = z.array(z.string());

function statePath(name: string): string {
  return join(STATE_DIR, name);
}

function readState(name: string): string | undefined {
  try {
    return readFileSync(statePath(name), "utf8");
  } catch (cause) {
    if (errnoCodeOf(cause) === "ENOENT") return undefined;

    throw cause;
  }
}

function writeState(name: string, text: string): void {
  const file = statePath(name);
  const temporary = `${file}.${String(process.pid)}.tmp`;

  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });

  try {
    writeFileSync(temporary, text, { mode: 0o600 });
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

export function readClosedIds(): ReadonlyArray<string> {
  const text = readState(CLOSED_NAME);

  if (text === undefined) return [];

  try {
    return IdsSchema.parse(JSON.parse(text));
  } catch (cause) {
    throw new Error(
      `${statePath(CLOSED_NAME)} is not a JSON list of note ids. Delete it to forget the closed notes.`,
      { cause },
    );
  }
}

export function addClosedId(id: string): void {
  const known = readClosedIds();

  if (known.includes(id)) return;

  writeState(CLOSED_NAME, `${JSON.stringify([...known, id])}\n`);
}

export function rememberLinkOrigin(link: string): string | undefined {
  const origin = new URL(link).origin;
  const before = readState(LINK_NAME)?.trim();

  if (before === origin) return undefined;

  writeState(LINK_NAME, `${origin}\n`);

  return before === undefined
    ? undefined
    : `Notes written at ${before} are not shown at ${origin}, because the browser keeps notes for each link.`;
}
