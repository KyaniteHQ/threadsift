import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { pasteScopes } from "../../../core/contract/agent-token-contract.ts";
import { RequestRefusalSchema } from "../../../core/contract/error-wire.ts";
import { itemPath } from "../../../core/contract/item-path.ts";
import { SavedItemResponseSchema } from "../../../core/contract/item-route-wire.ts";
import {
  SaveItemRequestSchema,
  SaveOvertakenSchema,
  SaveRefusalSchema,
  SaveWaitingSchema,
} from "../../../core/contract/save-wire.ts";
import type { NotSaved } from "../../../core/contract/save-wire.ts";
import { WAITING_TRIED_HOURS } from "../../../core/contract/waiting-tries-span.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { ITEM_CAP, access } from "../../../http/access.ts";
import { itemView } from "../../../http/item-view.ts";
import {
  PASTE_SCOPES,
  accessNote,
  accessRefusals,
  budgetRefusal,
  jsonBody,
  jsonRequest,
  restoringResponse,
} from "../../../http/openapi.ts";
import { refusing } from "../../../http/refusals.ts";
import { audienceOf } from "../../../http/route-input.ts";
import { callerOf, heldScopes, requireScopes } from "../../../http/token-scopes.ts";
import { refusalOf } from "../core/paste-refusal.ts";
import type { Refusal } from "../core/paste-refusal.ts";
import { paste } from "../core/paste.ts";
import {
  SAVE_ITEM_DESCRIPTION,
  SAVE_ITEM_REFUSED,
  SAVE_ITEM_TOO_LARGE,
} from "./save-route-text.ts";

const SAVE_ITEM = access("add", { body: ITEM_CAP });

const saveItemRoute = createRoute({
  method: "post",
  path: "/api/v1/items",
  middleware: SAVE_ITEM,
  description: `${SAVE_ITEM_DESCRIPTION} ${accessNote(SAVE_ITEM, PASTE_SCOPES)}`,
  request: { body: jsonRequest(SaveItemRequestSchema) },
  responses: {
    ...accessRefusals(SAVE_ITEM, PASTE_SCOPES),
    ...budgetRefusal("Nothing is saved."),
    201: jsonBody(
      SavedItemResponseSchema,
      "The link was new and is now an Item. It is `processing` until its text and Digest are there; read `GET /api/v1/items/{id}` to see it.",
    ),
    200: jsonBody(
      SavedItemResponseSchema,
      "The library held the link. With a `page` or `content` the link is not fetched. Otherwise the Item is fetched again, unless that already runs or the answer says `unchanged`.",
    ),
    202: jsonBody(
      SaveWaitingSchema,
      `The link did not open now, so it is a Waiting link. The Instance tries it again for ${String(WAITING_TRIED_HOURS)} hours and saves it when it opens.`,
    ),
    400: jsonBody(SaveRefusalSchema, SAVE_ITEM_REFUSED),
    409: jsonBody(
      SaveOvertakenSchema,
      "Another request removed or changed this Waiting link meanwhile. Nothing is saved.",
    ),
    413: jsonBody(RequestRefusalSchema, SAVE_ITEM_TOO_LARGE),
    503: restoringResponse("the link is not saved."),
  },
});

export function registerSaveRoute(app: OpenAPIHono, ports: Ports): void {
  app.openapi(saveItemRoute, async (c) => {
    const { url, digest, content, page, replaces } = c.req.valid("json");

    requireScopes(c, pasteScopes(digest !== undefined));

    const saved = await paste(ports, url, callerOf(c), {
      digest,
      content,
      page,
      replaces,
      policy: heldScopes(c).includes("delete") ? "replace" : "only-without-content",
    });

    if (saved.kind !== "saved") {
      const refusal: Refusal & { readonly body: NotSaved } = refusalOf(saved);

      return refusing(c, refusal);
    }

    const view = {
      item: itemView(saved.item, audienceOf(c)),
      url: itemPath(saved.item.id),
      ...(saved.unchanged === true ? { unchanged: true as const } : null),
    };

    return c.json(view, saved.created ? 201 : 200);
  });
}
