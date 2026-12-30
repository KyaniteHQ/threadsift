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
      "The link was new and is now an Item. The Item is `processing` until its fetch and Digest jobs end. Read `GET /api/items/{id}/status` until `status` leaves `processing`.",
    ),
    200: jsonBody(
      SavedItemResponseSchema,
      "An Item with the same normalized URL already existed. It is `processing` again and has a new fetch job, unless a job was already queued or running. With `page`, the open fetch job ends first, so the new job always publishes the page.",
    ),
    202: jsonBody(
      SaveWaitingSchema,
      "Nothing is saved yet: the site could not be reached, or the link was not opened. It is a Waiting link now, which `GET /api/waiting-links` lists. The Instance tries it again for a day and saves the Item when it opens.",
    ),
    400: jsonBody(SaveRefusalSchema, SAVE_ITEM_REFUSED),
    409: jsonBody(
      SaveOvertakenSchema,
      "The link was a Waiting link that another request removed or changed while this one opened it. Nothing is saved.",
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

    if (saved.kind !== "saved") return refusing(c, refusalOf(saved));

    const view = { item: itemView(saved.item, audienceOf(c)), url: itemPath(saved.item.id) };

    return c.json(view, saved.created ? 201 : 200);
  });
}
