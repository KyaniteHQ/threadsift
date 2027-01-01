import { browser } from "wxt/browser";
import type { z } from "zod";

import { INSTANCE_CALL_DEADLINE_MS } from "../../src/core/contract/request-waits.ts";
import { callInstance } from "./instance-call.ts";
import type { Call, CallOutcome } from "./instance-call.ts";
import { hostPattern } from "./instance-origin.ts";
import { logFailure, logFailureClass } from "./log.ts";

export function holdsInstanceAccess(origin: string): Promise<boolean> {
  return browser.permissions.contains({ origins: [hostPattern(origin)] });
}

export async function openSettings(): Promise<void> {
  try {
    await browser.runtime.openOptionsPage();
  } catch (cause) {
    logFailure("settings-open-failed", cause);
  }
}

export interface Config {
  readonly origin: string;
  readonly token: string;
}

const SENDABLE_TOKEN = /^[!-~]+$/u;

export function isSendableToken(token: string): boolean {
  return SENDABLE_TOKEN.test(token);
}

interface InstanceCall extends Pick<Call, "method" | "event"> {
  readonly body?: unknown;
  readonly redirect?: Call["redirect"];
  readonly deadlineMs?: number;
}

export function instanceRequest(
  { origin, token }: Readonly<Config>,
  path: string,
  {
    method,
    body,
    event,
    redirect = "error",
    deadlineMs = INSTANCE_CALL_DEADLINE_MS,
  }: Readonly<InstanceCall>,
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
    deadlineMs,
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
