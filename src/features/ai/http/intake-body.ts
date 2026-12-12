import type { Context } from "hono";
import { defineMiddleware } from "hono/handler";
import { HTTPException } from "hono/http-exception";

import { UNREADABLE_BODY } from "../../../core/contract/x-intake-contract.ts";
import type { CallbackEnv } from "../../../http/access-steps.ts";
import { refusedIntake } from "../../x/core/x-intake-answer.ts";

declare module "hono" {
  interface ContextVariableMap {
    intakeRefusal: string | undefined;
  }
}

export function refusedBody(
  c: Context,
  { error, logged }: Readonly<{ error: string; logged: string }>,
): Response {
  c.set("intakeRefusal", logged);

  return c.json({ error }, 400);
}

export const countedRefusals = defineMiddleware<CallbackEnv>(async (c, next) => {
  await next();

  const unreadable = c.error instanceof HTTPException && c.error.status === 400;
  const logged = unreadable ? UNREADABLE_BODY : c.get("intakeRefusal");

  if (logged !== undefined) await refusedIntake(c.get("ports"), c.get("callbackTask"), logged);
});
