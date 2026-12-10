import { randomBytes } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { z } from "zod";

import { bestEffort, errnoCodeOf, report, withCleanup } from "../../core/kernel/failure-log.ts";
import { parsedJson } from "../../core/kernel/parsed-json.ts";
import type { RunFolders } from "./grok-folders.ts";

const OWNER_ONLY = 0o600;

const LoginSchema = z
  .record(
    z.string(),
    z.looseObject({
      key: z.string().min(1),
      refresh_token: z.string().min(1),
      expires_at: z.string().min(1),
    }),
  )
  .refine((accounts) => Object.keys(accounts).length > 0);

const renewals = new Map<string, Promise<void>>();

async function inTurn(authFile: string, work: () => Promise<void>): Promise<void> {
  const turn = (renewals.get(authFile) ?? Promise.resolve()).then(work);
  const settled = turn.catch(() => {});

  renewals.set(authFile, settled);

  try {
    await turn;
  } finally {
    if (renewals.get(authFile) === settled) renewals.delete(authFile);
  }
}

function givenOf({ root }: Readonly<Pick<RunFolders, "root">>): string {
  return join(root, "auth.given");
}

export async function copyAuthInto(authFile: string, folders: Readonly<RunFolders>): Promise<void> {
  let login: string;

  try {
    login = await readFile(authFile, "utf8");
  } catch (cause) {
    if (errnoCodeOf(cause) === "ENOENT") return;

    throw cause;
  }

  await Promise.all([
    writeFile(folders.authFile, login, { mode: OWNER_ONLY }),
    writeFile(givenOf(folders), login, { mode: OWNER_ONLY }),
  ]);
}

export function keepRenewedLogin(authFile: string, folders: Readonly<RunFolders>): Promise<void> {
  return bestEffort({ event: "grok-login-not-kept", fields: {} }, () =>
    renewedLoginKept(authFile, folders),
  );
}

async function renewedLoginKept(authFile: string, folders: Readonly<RunFolders>): Promise<void> {
  const [now, given] = await Promise.all([
    readFile(folders.authFile, "utf8").catch(() => null),
    readFile(givenOf(folders), "utf8").catch(() => null),
  ]);

  if (now === null || given === null || now === given) return;

  if (parsedJson(LoginSchema, now) === null) {
    report("grok-login-unreadable", {});

    return;
  }

  await inTurn(authFile, () => replaceGiven(authFile, { now, given }));
}

async function replaceGiven(
  authFile: string,
  { now, given }: Readonly<{ now: string; given: string }>,
): Promise<void> {
  if ((await readFile(authFile, "utf8").catch(() => null)) !== given) return;

  const staged = `${authFile}.${randomBytes(6).toString("hex")}.tmp`;

  await withCleanup(
    { event: "grok-login-not-staged", fields: {} },
    async () => {
      await writeFile(staged, now, { mode: OWNER_ONLY });
      await rename(staged, authFile);
    },
    () => rm(staged, { force: true }),
  );
}
