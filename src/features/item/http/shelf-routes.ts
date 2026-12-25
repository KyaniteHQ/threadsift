import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "zod";

import { CanonicalNumberTextSchema } from "../../../core/contract/canonical-number.ts";
import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import {
  NEW_TODAY_MAX,
  OLDER_CHANGED_REFUSAL,
  OlderChangedSchema,
  OlderSwapRequestSchema,
  OlderSwapResponseSchema,
  SHELF_WITHOUT_MAX,
  ShelfResponseSchema,
} from "../../../core/contract/shelf-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { isLibraryChanged } from "../../../core/library-hold/library-identity.ts";
import { access } from "../../../http/access.ts";
import {
  accessNote,
  accessRefusals,
  jsonBody,
  jsonRequest,
  libraryChangedResponse,
  restoringResponse,
} from "../../../http/openapi.ts";
import { libraryChanged, restoring } from "../../../http/refusals.ts";
import { shownLibrary } from "../../../http/route-input.ts";
import { swapOlder } from "../core/older-item.ts";
import { isUnsettled, readShelf } from "../core/shelf.ts";

const OWNER = access("owner", { cache: "no-store" });

const DAY_CHANGING = { error: "The day changed during each read of the shelf. Send it again" };

const ShelfQuerySchema = z.object({
  reading: CanonicalNumberTextSchema.optional(),
  without: z
    .string()
    .transform((ids) => (ids === "" ? [] : ids.split(",")))
    .pipe(z.array(CanonicalNumberTextSchema).max(SHELF_WITHOUT_MAX))
    .optional()
    .meta({
      description: `At most ${String(SHELF_WITHOUT_MAX)} Item ids, separated by commas, that \`reading\` and \`newToday\` leave out. \`older\` keeps its Item, because the Instance stores it for the day.`,
    }),
});

const shelfRoute = createRoute({
  method: "get",
  path: "/api/shelf",
  middleware: OWNER,
  description: `The Items at the top of the library: the one to continue, the newest of today and the older Item of the day. ${accessNote(OWNER)} The first read of a UTC day records that day's older Item, or that the day has none, so this read writes.`,
  request: { query: ShelfQuerySchema },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      ShelfResponseSchema,
      `\`day\` is 00:00 UTC of the day the answer describes, by the clock of the database. \`reading\` is the Item that the parameter \`reading\` names when it is Started, else the newest saved Started Item, or null. \`newToday\` holds the ${String(NEW_TODAY_MAX)} newest saved Items of the day, without the one in \`reading\`. \`older\` is the older Item of the day, or null when the day has none; it can be the Item in \`reading\` too. \`restoring\` is true only when a Restore prevents the read from recording an older Item. An Item is eligible as the older Item when it was saved before the day, stores text or a thread or a repository (a Link-only Item is never picked), is not Read, and was not the older Item of the previous UTC day. The pick is the eligible Item never picked, then the one picked longest ago, then the oldest saved, then the lowest id. The Instance keeps it for the day, also when the owner reads it, until \`POST /api/shelf/older\` replaces it. When it is deleted or becomes Link-only, the next read picks another. When a replaced Item regains content that day, the readable pick with the highest id is shown. A day with no eligible Item stays without one.`,
    ),
    400: jsonBody(ErrorResponseSchema, "`reading` or `without` is malformed."),
    412: libraryChangedResponse("nothing is read or recorded."),
    503: jsonBody(
      ErrorResponseSchema,
      "The UTC day changed during each of the 3 reads of this request. Nothing is recorded. Send the request again.",
    ),
  },
});

const swapOlderRoute = createRoute({
  method: "post",
  path: "/api/shelf/older",
  middleware: OWNER,
  description: `Replace the older Item of the day with another one. ${accessNote(OWNER)}`,
  request: { body: jsonRequest(OlderSwapRequestSchema) },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      OlderSwapResponseSchema,
      "The older Item of the day after the swap. It is the Item that `replaces` names when no other Item is eligible. An Item never shown comes first, then the one shown longest ago, then the Items shown the day before or swapped out today, in the order they were saved. So repeated swaps reach every eligible Item, but one can come back before the last of them has shown, and the Item of the day before can return.",
    ),
    400: jsonBody(ErrorResponseSchema, "`replaces` is not an Item id, or `day` is not 00:00 UTC."),
    409: jsonBody(
      OlderChangedSchema,
      `\`day\` is not the current UTC day, or \`replaces\` is not the older Item of that day any more (\`code\` is \`${OLDER_CHANGED_REFUSAL.code}\`). Nothing changes. Read \`GET /api/shelf\` again.`,
    ),
    412: libraryChangedResponse("nothing changes."),
    503: restoringResponse("nothing changes."),
  },
});

export function registerShelfRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(shelfRoute, async (c) => {
    const { reading = null, without = [] } = c.req.valid("query");
    const shelf = await readShelf(ports.db, { reading, without }, shownLibrary(c));

    if (isLibraryChanged(shelf)) return libraryChanged(c);

    return isUnsettled(shelf) ? c.json(DAY_CHANGING, 503) : c.json(shelf, 200);
  });

  app.openapi(swapOlderRoute, async (c) => {
    const swapped = await swapOlder(ports.db, c.req.valid("json"), shownLibrary(c));

    switch (swapped.kind) {
      case "swapped":
        return c.json({ older: swapped.older }, 200);
      case "older-changed":
        return c.json(OLDER_CHANGED_REFUSAL, 409);
      case "library-changed":
        return libraryChanged(c);
      case "restoring":
        return restoring(c);
      default: {
        const exhaustive: never = swapped;

        return exhaustive;
      }
    }
  });
}
