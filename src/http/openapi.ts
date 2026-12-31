import type { ZodType } from "zod";

import { DATABASE_HEADER, LIBRARY_CHANGED_CODE } from "../core/contract/access-contract.ts";
import { BUDGET_SPENT } from "../core/contract/agent-token-contract.ts";
import type { Scope } from "../core/contract/agent-token-contract.ts";
import {
  BudgetRefusalSchema,
  ErrorResponseSchema,
  LibraryChangedSchema,
  RequestRefusalSchema,
  UnavailableResponseSchema,
} from "../core/contract/error-wire.ts";
import { RESTORING_CODE } from "../core/contract/restore-contract.ts";
import { CHALLENGES } from "./bearer.ts";
import { cacheHeaders } from "./response-headers.ts";
import type { CacheKind } from "./response-headers.ts";

export const PASTE_SCOPES =
  " A body with a `digest` needs the `change` scope as well. Replacing stored content with `page` or `content` needs `delete`. If the token lacks `delete`, the 403 response names that scope in `scope`.";

export function codeList(words: ReadonlyArray<string>, joint = "and"): string {
  const quoted = words.map((word) => `\`${word}\``);
  const last = quoted.at(-1);

  return quoted.length < 2
    ? quoted.join("")
    : `${quoted.slice(0, -1).join(", ")} ${joint} ${String(last)}`;
}

export function jsonBody<T extends ZodType>(schema: T, description: string) {
  return { description, content: { "application/json": { schema } } };
}

export const errorBody = (description: string) => jsonBody(ErrorResponseSchema, description);

export function jsonRequest<T extends ZodType>(schema: T) {
  return { required: true, content: { "application/json": { schema } } };
}

export const noContent = (description: string) => ({ description });

interface Gated {
  readonly who: "owner" | Scope;
  readonly also?: Scope | undefined;
}

const scopesOf = ({ who, also }: Readonly<Gated>) => (also === undefined ? [who] : [also, who]);

export function accessNote(gate: Readonly<Gated>, extra = ""): string {
  return gate.who === "owner"
    ? `Only the owner's session may call this; an agent token gets 403.${extra}`
    : `An agent token needs ${codeList(scopesOf(gate))} among its scopes.${extra}`;
}

export function gated<Plan extends Gated>(plan: Plan, does?: string) {
  const note = accessNote(plan);

  return { middleware: plan, description: does === undefined ? note : `${does} ${note}` };
}

export function accessRefusals(gate: Readonly<Gated>, extra = "") {
  return {
    401: jsonBody(
      RequestRefusalSchema,
      `The request has no owner session and no agent token, its \`Authorization\` header is not a bearer credential, or the agent token is unknown or revoked (\`code\` is \`unknown-token\`). \`WWW-Authenticate\` is \`${CHALLENGES.missing}\`, and \`${CHALLENGES.unknown}\` when the agent token is unknown or revoked.`,
    ),
    403: jsonBody(
      RequestRefusalSchema,
      gate.who === "owner"
        ? `An agent token called this.${extra}`
        : `The agent token lacks the scope ${codeList(scopesOf(gate), "or")} (\`scope\` names it).${extra}`,
    ),
  };
}

export function cacheHeaderList(kind: CacheKind): string {
  return codeList(Object.entries(cacheHeaders(kind)).map(([name, value]) => `${name}: ${value}`));
}

export function budgetRefusal(whatIsSaved: string) {
  return {
    429: jsonBody(
      BudgetRefusalSchema,
      `The agent token has added its daily budget of Items. ${whatIsSaved} \`code\` is \`${BUDGET_SPENT}\`, and \`Retry-After\` gives the seconds until 00:00 UTC, when the budget starts again. A link the library already holds is not counted and is still answered. The owner's session has no budget.`,
    ),
  };
}

export function libraryChangedResponse(whatIsSaved: string) {
  return jsonBody(
    LibraryChangedSchema,
    `The owner's session named another library in \`${DATABASE_HEADER}\` than the one the Instance holds now, because a Restore replaced it, or named none (\`code\` is \`${LIBRARY_CHANGED_CODE}\`). So ${whatIsSaved} An agent token sends no such header.`,
  );
}

export function restoringResponse(whatIsSaved: string) {
  return jsonBody(
    UnavailableResponseSchema,
    `A restore holds the library (\`code\` is \`${RESTORING_CODE}\`): it runs, or it failed after it wrote records and waits to be resumed or cancelled. So ${whatIsSaved} Reads and deletes work meanwhile. Send the request again when the restore has finished or was cancelled.`,
  );
}
