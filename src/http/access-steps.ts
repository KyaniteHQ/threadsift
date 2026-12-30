import type { MiddlewareHandler } from "hono";
import { csrf } from "hono/csrf";

import type { AiTaskRow } from "../core/ai-tasks/ai-task-state.ts";
import type { Scope } from "../core/contract/agent-token-contract.ts";
import { presentedToken } from "../features/access/core/bearer.ts";
import { signInRequired, refusedBearer } from "./bearer.ts";
import type { CacheKind } from "./response-headers.ts";
import { ownerHasSession } from "./session-cookie.ts";
import { requireScopes } from "./token-scopes.ts";

export interface CallbackEnv {
  Variables: { callbackTask: AiTaskRow };
}

export type Ctx = Parameters<MiddlewareHandler>[0];

type Needs = "owner" | "any" | Scope;

export type OriginCheck = "none" | "always" | "unless-authorization";

export interface Plan {
  readonly demo: "read" | "refuse";
  readonly credentials: Needs | null;
  readonly also?: Scope | undefined;
  readonly csrf: OriginCheck;
  readonly after: "next" | "credential";
  readonly cache: CacheKind | null;
}

const NOT_FOR_TOKENS = "Agent tokens cannot use this route";

const cross = csrf();

export const CSRF_SAFE_METHODS: ReadonlyArray<string> = ["get", "head", "options"];

export const CSRF_FORM_TYPES = [
  "application/x-www-form-urlencoded",
  "multipart/form-data",
  "text/plain",
  "text/ping",
] as const;

async function credentials(c: Ctx, needs: Needs, also?: Scope): Promise<Response | undefined> {
  const authorization = c.req.header("authorization");

  if (authorization !== undefined) {
    const presented = await presentedToken(c.get("ports"), authorization);

    if (presented.kind !== "token") return refusedBearer(c, presented);

    c.set("principal", { kind: "token", ...presented.token });

    if (needs === "owner") {
      return c.json({ error: NOT_FOR_TOKENS }, 403);
    }

    if (needs !== "any") requireScopes(c, also === undefined ? [needs] : [also, needs]);

    return undefined;
  }

  if (await ownerHasSession(c, c.get("ports"))) {
    c.set("principal", { kind: "owner" });

    return undefined;
  }

  return signInRequired(c);
}

export async function admit(
  c: Ctx,
  { credentials: needs, also, csrf: checksOrigin }: Readonly<Plan>,
): Promise<Response | undefined> {
  const refusal = needs === null ? undefined : await credentials(c, needs, also);

  const skipped =
    checksOrigin === "unless-authorization" && c.req.header("authorization") !== undefined;

  if (refusal === undefined && checksOrigin !== "none" && !skipped) {
    await cross(c, async () => {});
  }

  return refusal;
}
