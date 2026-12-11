import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { z } from "zod";
import type { ZodType } from "zod";

import { errnoCodeOf } from "../../src/core/kernel/failure-log.ts";

const STATE_DIR = join(homedir(), ".local", "state", "threadsift");

const CLOSED_NAME = "ui-notes-closed.json";

const LINK_NAME = "ui-notes-link";

const FETCH_MS = 2000;

const IdsSchema = z.array(z.string());

const SessionsSchema = z.array(z.object({ id: z.string() }));

const SessionSchema = z.object({
  annotations: z.array(z.object({ id: z.string(), status: z.string() })),
});

const CLOSED_STATUSES: ReadonlySet<string> = new Set(["resolved", "dismissed"]);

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

async function parsedFrom<Parsed>(url: string, schema: ZodType<Parsed>): Promise<Parsed> {
  const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_MS) });

  if (!response.ok) throw new Error(`GET ${url} answered ${String(response.status)}.`);

  return schema.parse(await response.json());
}

async function closedOn(address: string): Promise<ReadonlyArray<string>> {
  const sessions = await parsedFrom(`${address}/sessions`, SessionsSchema);
  const details = await Promise.all(
    sessions.map(({ id }) => parsedFrom(`${address}/sessions/${id}`, SessionSchema)),
  );

  return details.flatMap(({ annotations }) =>
    annotations.filter(({ status }) => CLOSED_STATUSES.has(status)).map(({ id }) => id),
  );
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

export async function saveClosedIds(address: string): Promise<void> {
  const closed = await closedOn(address);
  const known = readClosedIds();
  const merged = [...new Set([...known, ...closed])];

  if (merged.length === known.length) return;

  writeState(CLOSED_NAME, `${JSON.stringify(merged)}\n`);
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
