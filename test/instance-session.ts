import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import { hasOwner } from "../src/features/access/core/owner.ts";
import { prepareSession, sessionWrites } from "../src/features/access/core/sessions.ts";
import type { createApp } from "../src/http/app.ts";

const SESSION_COOKIE = "__Host-threadsift_session";

const READ_METHODS = new Set(["GET", "HEAD"]);

export function libraryHeader(method: string, name: () => string): Record<string, string> {
  return READ_METHODS.has(method.toUpperCase()) ? {} : { [DATABASE_HEADER]: name() };
}

export function sessionPair(response: Readonly<Response>): string | null | undefined {
  const header = response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`));

  if (header === undefined) return undefined;

  const [pair = ""] = header.split(";");

  return pair === `${SESSION_COOKIE}=` ? null : pair;
}

export async function ownerSessionCookie({
  crypto,
  db,
}: Parameters<typeof createApp>[0]): Promise<string> {
  if (!(await hasOwner(db))) throw new Error("The copied database has no owner");

  const session = prepareSession(crypto);
  await db.batch(sessionWrites(db, session));

  return `${SESSION_COOKIE}=${session.id}`;
}
