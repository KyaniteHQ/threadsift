import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

import type { Ports } from "../core/kernel/ports.ts";
import type { SignedIn } from "../features/access/core/owner.ts";
import { checkSession } from "../features/access/core/sessions.ts";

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

export function sessionSent(c: Context, { session }: SignedIn) {
  setCookie(c, COOKIE_NAME, session.id, { ...ATTRIBUTES, maxAge: session.maxAge });

  return c.body(null, 204);
}

export function clearSession(c: Context): void {
  deleteCookie(c, COOKIE_NAME, ATTRIBUTES);
}

export async function ownerHasSession(c: Context, ports: Ports): Promise<boolean> {
  const id = sessionIdOf(c);

  return id !== undefined && (await checkSession(ports, id));
}
