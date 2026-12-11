import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { z } from "zod";
import type { ZodType } from "zod";

const CLOSED_FILE = join(homedir(), ".local", "state", "threadsift", "ui-notes-closed.json");

const FETCH_MS = 2000;

const IdsSchema = z.array(z.string());

const SessionsSchema = z.array(z.object({ id: z.string() }));

const SessionSchema = z.object({
  annotations: z.array(z.object({ id: z.string(), status: z.string() })),
});

const CLOSED_STATUSES: ReadonlySet<string> = new Set(["resolved", "dismissed"]);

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
  if (!existsSync(CLOSED_FILE)) return [];

  try {
    return IdsSchema.parse(JSON.parse(readFileSync(CLOSED_FILE, "utf8")));
  } catch (cause) {
    throw new Error(
      `${CLOSED_FILE} is not a JSON list of note ids. Delete it to forget the closed notes.`,
      {
        cause,
      },
    );
  }
}

export async function saveClosedIds(address: string): Promise<void> {
  const closed = await closedOn(address);

  if (closed.length === 0) return;

  const merged = [...new Set([...readClosedIds(), ...closed])];
  const temporary = `${CLOSED_FILE}.${String(process.pid)}.tmp`;

  mkdirSync(dirname(CLOSED_FILE), { recursive: true, mode: 0o700 });

  try {
    writeFileSync(temporary, `${JSON.stringify(merged)}\n`, { mode: 0o600 });
    renameSync(temporary, CLOSED_FILE);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}
