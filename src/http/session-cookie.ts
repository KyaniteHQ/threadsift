import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

import type { Ports } from "../core/kernel/ports.ts";
import { checkSession } from "../features/access/core/sessions.ts";
import type { StartedSession } from "../features/access/core/sessions.ts";

const COOKIE_NAME = "threadsift_session";

const ATTRIBUTES = {
  prefix: "host",
  httpOnly: true,
  secure: true,
  sameSite: "Lax",
  path: "/",
} as const;

export function sessionIdOf(c: Context): string | undefined {
  return getCookie(c, COOKIE_NAME, "host");
}

export function sendSession(c: Context, session: StartedSession): void {
  setCookie(c, COOKIE_NAME, session.id, { ...ATTRIBUTES, maxAge: session.maxAge });
}

export function clearSession(c: Context): void {
  deleteCookie(c, COOKIE_NAME, ATTRIBUTES);
}

export async function ownerHasSession(c: Context, ports: Ports): Promise<boolean> {
  const id = sessionIdOf(c);

  if (id === undefined) {
    return false;
  }

  return (await checkSession(ports, id)).valid;
}
