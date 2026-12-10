import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";

import { LOG_RESET_CODE_LIFETIME_MS } from "../../../core/contract/access-contract.ts";

const COOKIE_NAME = "threadsift_reset_browser";

export function resetBrowserOf(c: Context): string | undefined {
  return getCookie(c, COOKIE_NAME, "host");
}

export function sendResetBrowser(c: Context, browser: string): void {
  setCookie(c, COOKIE_NAME, browser, {
    prefix: "host",
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    path: "/",
    maxAge: LOG_RESET_CODE_LIFETIME_MS / 1000,
  });
}
