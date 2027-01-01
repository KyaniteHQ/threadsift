import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { ITEM_CHANGED_CODE } from "../../../core/contract/access-contract.ts";
import {
  CORRECTIONS_MAX,
  CorrectedSchema,
  CorrectionConflictSchema,
  CorrectionRequestSchema,
} from "../../../core/contract/correction-contract.ts";
import { ErrorResponseSchema, LibraryChangedSchema } from "../../../core/contract/error-wire.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import {
  isLibraryChanged,
  unlessChangedWhileHeld,
} from "../../../core/library-hold/library-identity.ts";
import { whileOpen } from "../../../core/library-hold/restore-hold.ts";
import { access } from "../../../http/access.ts";
import {
  accessNote,
  accessRefusals,
  jsonBody,
  jsonRequest,
  restoringResponse,
} from "../../../http/openapi.ts";
import { libraryChanged, notFound, restoring } from "../../../http/refusals.ts";
import { callerName } from "../../../http/token-scopes.ts";
import { correctItems } from "../core/correction.ts";

const CHANGED =
  "These Items changed after you read them, or are being read again. Nothing is corrected";

const CORRECT = access("change");

const correctionRoute = createRoute({
  method: "patch",
  path: "/api/v1/items",
  middleware: CORRECT,
  description: `Correct the title, Topic and Tags of 1 to ${String(CORRECTIONS_MAX)} Items, all or none. The owner can undo one call as a whole for 7 days. \`library\` and the \`revision\` of each Item come from the read. \`tags\` is the whole new list. A Topic or Tag that the library knows keeps its spelling, with one exception: a name that the Item already has, sent with other capitals, gets these capitals for every Item that has it, and Undo does not bring the old ones back. A later Digest or Tidying can give the Item other Topics and Tags, but only a correction changes the capitals of a name. ${accessNote(CORRECT)}`,
  request: { body: jsonRequest(CorrectionRequestSchema) },
  responses: {
    ...accessRefusals(CORRECT),
    200: jsonBody(
      CorrectedSchema,
      "Every Item has the values asked for. `items` holds their revisions now. An Item that had the values already counts, whatever its revision. A known Topic or Tag that the call added with other capitals than the library's is no such value: the same call again answers 409.",
    ),
    400: jsonBody(
      ErrorResponseSchema,
      "A `title` was sent for an Item without a Digest, or the call writes one Topic or Tag with two different capitals. Nothing is corrected.",
    ),
    404: jsonBody(ErrorResponseSchema, "One of the ids names no Item. Nothing is corrected."),
    409: jsonBody(
      CorrectionConflictSchema,
      `An Item changed after the read (\`code\` is \`${ITEM_CHANGED_CODE}\`). Nothing is corrected. \`items\` holds those Items with their revision now: read them again before you send the call again.`,
    ),
    412: jsonBody(
      LibraryChangedSchema,
      "`library` is not the library the Instance holds now, because a Restore replaced it. Nothing is corrected. Read the Items again.",
    ),
    503: restoringResponse("nothing is corrected."),
  },
});

export function registerCorrectionRoute(app: OpenAPIHono, ports: Ports): void {
  app.openapi(correctionRoute, async (c) => {
    const { library, changes } = c.req.valid("json");
    const corrected = await unlessChangedWhileHeld(
      ports.db,
      library,
      await whileOpen(() => correctItems(ports, { caller: callerName(c), library, changes })),
    );

    if (isLibraryChanged(corrected)) return libraryChanged(c);

    switch (corrected.kind) {
      case "corrected":
        return c.json({ items: corrected.items }, 200);
      case "missing":
        return notFound(c);
      case "untitled":
        return c.json(
          { error: `Item ${String(corrected.id)} has no Digest, so it takes no title` },
          400,
        );
      case ITEM_CHANGED_CODE:
        return c.json({ error: CHANGED, code: ITEM_CHANGED_CODE, items: corrected.items }, 409);
      case "restoring":
        return restoring(c);
      default:
        return corrected satisfies never;
    }
  });
}
