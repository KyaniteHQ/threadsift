import { browser } from "wxt/browser";
import type { Browser } from "wxt/browser";
import type { z } from "zod";

import { INSTANCE_CALL_DEADLINE_MS } from "../../src/core/contract/reddit-relay-contract.ts";
import { callInstance } from "./instance-call.ts";
import type { Call, CallOutcome } from "./instance-call.ts";
import { hostPattern } from "./instance-origin.ts";
import { logFailure, logFailureClass } from "./log.ts";

export const REDDIT_HOSTS = ["https://*.reddit.com/*"];

export const REDDIT_PERMISSIONS: Browser.permissions.Permissions = {
  permissions: ["cookies"],
  origins: REDDIT_HOSTS,
};

export function holdsInstanceAccess(origin: string): Promise<boolean> {
  return browser.permissions.contains({ origins: [hostPattern(origin)] });
}

export function holdsRedditConnect(): Promise<boolean> {
  return browser.permissions.contains(REDDIT_PERMISSIONS);
}

export async function openSettings(): Promise<void> {
  try {
    await browser.runtime.openOptionsPage();
  } catch (cause) {
    logFailure("settings-open-failed", cause);
  }
}

export async function requestAccess(
  request: () => Promise<boolean>,
  event: string,
): Promise<boolean | null> {
  try {
    return await request();
  } catch (cause) {
    logFailure(event, cause);

    return null;
  }
}

export interface Config {
  readonly origin: string;
  readonly token: string;
}

interface InstanceCall extends Pick<Call, "method" | "event"> {
  readonly body?: unknown;
  readonly redirect?: Call["redirect"];
}

export function instanceRequest(
  { origin, token }: Readonly<Config>,
  path: string,
  { method, body, event, redirect = "error" }: Readonly<InstanceCall>,
): Promise<CallOutcome> {
  const authorization = `Bearer ${token}`;

  return callInstance({
    url: new URL(path, origin),
    hostMatch: hostPattern(origin),
    method,
    headers:
      body === undefined
        ? { authorization }
        : { authorization, "content-type": "application/json" },
    body: body === undefined ? null : JSON.stringify(body),
    redirect,
    deadlineMs: INSTANCE_CALL_DEADLINE_MS,
    event,
  });
}

export async function instanceAnswer<Schema extends z.ZodType>(
  response: Response,
  schema: Schema,
): Promise<z.output<Schema> | null> {
  const body: unknown = await response.json().catch((cause: unknown) => {
    logFailureClass("answer-read-failed", cause);
    return null;
  });
  const answer = schema.safeParse(body);

  return answer.success ? answer.data : null;
}
