import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";

import { SCOPES, missingScope } from "../core/contract/agent-token-contract.ts";
import type { Scope, NeededScopes } from "../core/contract/agent-token-contract.ts";
import { DEMO_REFUSAL, scopeRefusal } from "../core/contract/error-wire.ts";
import type { Caller } from "../features/access/core/caller.ts";

type Principal =
  | Extract<Caller, { readonly kind: "owner" }>
  | (Extract<Caller, { readonly kind: "token" }> & {
      readonly name: string;
      readonly scopes: ReadonlyArray<Scope>;
    })
  | { readonly kind: "visitor" };

declare module "hono" {
  interface ContextVariableMap {
    principal: Principal;
  }
}

function refusedVisitor(): HTTPException {
  return new HTTPException(403, { message: DEMO_REFUSAL });
}

export function requireScopes(c: Context, needed: NeededScopes): void {
  const principal = c.get("principal");

  switch (principal.kind) {
    case "owner":
      return;
    case "visitor":
      throw refusedVisitor();
    case "token": {
      const missing = missingScope(principal.scopes, needed);

      if (missing !== undefined) {
        throw new HTTPException(403, {
          res: Response.json(scopeRefusal(missing), { status: 403 }),
        });
      }

      return;
    }

    default:
      return principal satisfies never;
  }
}

export function heldScopes(c: Context): ReadonlyArray<Scope> {
  const principal = c.get("principal");

  switch (principal.kind) {
    case "owner":
      return SCOPES;
    case "token":
      return principal.scopes;
    case "visitor":
      return [];
    default:
      return principal satisfies never;
  }
}

export function callerName(c: Context): string {
  const principal = c.get("principal");

  return principal.kind === "token" ? principal.name : "You";
}

export function callerOf(c: Context): Caller {
  const principal = c.get("principal");

  switch (principal.kind) {
    case "owner":
      return { kind: "owner" };
    case "token":
      return { kind: "token", id: principal.id };
    case "visitor":
      throw refusedVisitor();
    default:
      return principal satisfies never;
  }
}
