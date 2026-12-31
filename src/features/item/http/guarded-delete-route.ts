import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { deleteItemAt } from "../../../core/compose/guarded-delete.ts";
import {
  ITEM_CHANGED_CODE,
  SIGNED_IN_AGAIN_CODE,
  TOO_EARLY_CODE,
  TOO_LATE_CODE,
} from "../../../core/contract/access-contract.ts";
import {
  DELETE_BOUND_MS,
  DeleteRefusedSchema,
  GuardedDeleteRequestSchema,
  GuardedDeleteResponseSchema,
} from "../../../core/contract/guarded-delete-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { signInRequired } from "../../../http/bearer.ts";
import { itemView } from "../../../http/item-view.ts";
import {
  accessNote,
  accessRefusals,
  jsonBody,
  jsonRequest,
  libraryChangedResponse,
} from "../../../http/openapi.ts";
import { libraryChanged } from "../../../http/refusals.ts";
import { IdParamSchema, audienceOf, shownLibrary } from "../../../http/route-input.ts";
import { sessionIdOf } from "../../../http/session-cookie.ts";
import { signInOf } from "../../access/core/sessions.ts";

const OWNER = access("owner");

const SIGNED_IN_AGAIN_REFUSAL = {
  error:
    "The owner pressed delete under another sign-in. Read GET /api/session and ask the owner again",
  code: SIGNED_IN_AGAIN_CODE,
} as const;

const ERRORS = {
  [ITEM_CHANGED_CODE]:
    "The Item changed after the owner saw it. The answer holds the Item as it is now",
  [TOO_LATE_CODE]: "The request reached the library after its deadline, so nothing is deleted",
  [TOO_EARLY_CODE]: "The deadline is too far ahead, so nothing is deleted",
} as const;

const guardedDeleteRoute = createRoute({
  method: "post",
  path: "/api/items/{id}/delete",
  middleware: OWNER,
  description: `Delete an Item as the owner saw it, before a deadline. A request that lands late, or twice, deletes nothing the owner did not see. ${accessNote(OWNER)}`,
  request: { params: IdParamSchema, body: jsonRequest(GuardedDeleteRequestSchema) },
  responses: {
    ...accessRefusals(OWNER, " Nothing is deleted."),
    200: jsonBody(
      GuardedDeleteResponseSchema,
      "`deleted`: the Item is deleted now, as DELETE /api/v1/items/{id} deletes it. `gone`: this library holds no Item with this id, as after an earlier delete.",
    ),
    409: jsonBody(
      DeleteRefusedSchema,
      `Nothing is deleted. \`${SIGNED_IN_AGAIN_CODE}\`: \`signIn\` names another sign-in than the request's cookie. The other codes come with \`item\`, the Item as it is now, and the first that applies is given. \`${ITEM_CHANGED_CODE}\`: \`itemRevision\` is not its \`revision\`. \`${TOO_LATE_CODE}\`: \`notAfter\` has passed. \`${TOO_EARLY_CODE}\`: \`notAfter\` is more than ${String(DELETE_BOUND_MS / 1000)} seconds ahead.`,
    ),
    412: libraryChangedResponse("nothing is deleted."),
  },
});

export function registerGuardedDeleteRoute(app: OpenAPIHono, ports: Ports): void {
  app.openapi(guardedDeleteRoute, async (c) => {
    const { signIn, ...press } = c.req.valid("json");
    const sessionId = sessionIdOf(c) ?? "";

    if (signIn !== signInOf(ports.crypto, sessionId)) {
      return c.json(SIGNED_IN_AGAIN_REFUSAL, 409);
    }

    const { id } = c.req.valid("param");
    const answer = await deleteItemAt(ports, id, { ...press, sessionId }, shownLibrary(c));

    switch (answer.kind) {
      case "deleted":
        return c.json({ outcome: answer.kind, raised: answer.raised }, 200);
      case "gone":
        return c.json({ outcome: answer.kind }, 200);
      case "signed-out":
        return signInRequired(c);
      case "library-changed":
        return libraryChanged(c);
      case ITEM_CHANGED_CODE:
      case TOO_LATE_CODE:
      case TOO_EARLY_CODE:
        return c.json(
          {
            error: ERRORS[answer.kind],
            code: answer.kind,
            item: itemView(answer.item, audienceOf(c)),
          },
          409,
        );
      default:
        return answer satisfies never;
    }
  });
}
