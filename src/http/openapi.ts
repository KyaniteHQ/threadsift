import type { ZodType } from "zod";

import { DATABASE_HEADER, LIBRARY_CHANGED_CODE } from "../core/contract/access-contract.ts";
import { BUDGET_SPENT } from "../core/contract/agent-token-contract.ts";
import type { Scope } from "../core/contract/agent-token-contract.ts";
import {
  LibraryChangedSchema,
  RequestRefusalSchema,
  SearchIndexingResponseSchema,
  UnavailableResponseSchema,
} from "../core/contract/error-wire.ts";
import { RESTORING_CODE } from "../core/contract/restore-contract.ts";
import { SEARCH_INDEXING_CODE } from "../core/contract/search-indexing.ts";
import { CHALLENGES } from "./bearer.ts";
import { cacheHeaders } from "./response-headers.ts";
import type { CacheKind } from "./response-headers.ts";

export const PASTE_SCOPES =
  " A body with a `digest` needs the `digest` scope as well. Replacing stored content with `page` or `content` needs `delete`, except for a thread fill. If the token lacks `delete`, the 403 response names that scope in `scope`.";

export function codeList(words: ReadonlyArray<string>): string {
  const quoted = words.map((word) => `\`${word}\``);
  const last = quoted.at(-1);

  return quoted.length < 2
    ? quoted.join("")
    : `${quoted.slice(0, -1).join(", ")} and ${String(last)}`;
}

export function jsonBody<T extends ZodType>(schema: T, description: string) {
  return { description, content: { "application/json": { schema } } };
}

export function jsonRequest<T extends ZodType>(schema: T) {
  return { required: true, content: { "application/json": { schema } } };
}

export const noContent = (description: string) => ({ description });

interface Gated {
  readonly who: "owner" | Scope;
}

export function accessNote({ who }: Readonly<Gated>, extra = ""): string {
  return who === "owner"
    ? `Only the owner's session may call this; an agent token gets 403.${extra}`
    : `An agent token needs the \`${who}\` scope.${extra}`;
}

export function gated<Plan extends Gated>(plan: Plan) {
  return { middleware: plan, description: accessNote(plan) };
}

export function accessRefusals({ who }: Readonly<Gated>, extra = "") {
  return {
    401: jsonBody(
      RequestRefusalSchema,
      `The request has no owner session and no agent token, its \`Authorization\` header is not a bearer credential, or the agent token is unknown or revoked (\`code\` is \`unknown-token\`). \`WWW-Authenticate\` is \`${CHALLENGES.missing}\`, and \`${CHALLENGES.unknown}\` when the agent token is unknown or revoked.`,
    ),
    403: jsonBody(
      RequestRefusalSchema,
      who === "owner"
        ? `An agent token called this.${extra}`
        : `The agent token lacks the \`${who}\` scope (\`scope\` names it).${extra}`,
    ),
  };
}

export function cacheHeaderList(kind: CacheKind): string {
  return codeList(Object.entries(cacheHeaders(kind)).map(([name, value]) => `${name}: ${value}`));
}

export function budgetRefusal<Schema extends ZodType>(whatIsSaved: string, schema: Schema) {
  return {
    429: jsonBody(
      schema,
      `The agent token has added its daily budget of Items. ${whatIsSaved} \`code\` is \`${BUDGET_SPENT}\`, and \`Retry-After\` gives the seconds until 00:00 UTC, when the budget starts again. A link the library already holds is not counted and is still answered. The owner's session has no budget.`,
    ),
  };
}

const OTHER_LIBRARY = {
  header: {
    named: `The owner's session named another library in \`${DATABASE_HEADER}\` than the one the Instance holds now, because a Restore replaced it, or named none`,
    held: "The header holds `database` of GET /api/session; an agent token sends none.",
  },
  body: {
    named:
      "The request named another library in `database` of its body than the one the Instance holds now, because a Restore replaced it",
    held: "The field holds `database` of GET /api/session.",
  },
} as const;

export type LibraryPlace = keyof typeof OTHER_LIBRARY;

export function libraryChangedResponse(whatIsSaved: string, place: LibraryPlace = "header") {
  const { named, held } = OTHER_LIBRARY[place];

  return jsonBody(
    LibraryChangedSchema,
    `${named} (\`code\` is \`${LIBRARY_CHANGED_CODE}\`). So ${whatIsSaved} ${held}`,
  );
}

export function searchIndexingResponse() {
  return jsonBody(
    SearchIndexingResponseSchema,
    `A search (a request with \`q\`) found text of the library that its index does not hold yet after an update (\`code\` is \`${SEARCH_INDEXING_CODE}\`). It answers no Items, because a partial answer would look complete. A request without \`q\` is not affected. Send the request again after the seconds in \`Retry-After\`.`,
  );
}

export function restoringResponse(whatIsSaved: string) {
  return jsonBody(
    UnavailableResponseSchema,
    `A restore holds the library (\`code\` is \`${RESTORING_CODE}\`): it runs, or it failed after it wrote records and waits to be resumed or cancelled. So ${whatIsSaved} Reads and deletes work meanwhile. Send the request again when the restore has finished or was cancelled.`,
  );
}
