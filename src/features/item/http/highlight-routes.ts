import { createRoute, z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import { CONTEXT_CODE_POINTS } from "../../../core/contract/highlight-anchor.ts";
import {
  CreateHighlightRequestSchema,
  HighlightConflictSchema,
  HighlightResponseSchema,
  RemoveHighlightRequestSchema,
  SELECTOR_MISMATCH,
  SelectorMismatchSchema,
} from "../../../core/contract/highlight-contract.ts";
import {
  NoteConflictSchema,
  NoteResponseSchema,
  SaveNoteRequestSchema,
} from "../../../core/contract/note-contract.ts";
import { RevisedItemSchema } from "../../../core/contract/revised-item.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import {
  accessRefusals,
  gated,
  jsonBody,
  jsonRequest,
  libraryChangedResponse,
  restoringResponse,
} from "../../../http/openapi.ts";
import { libraryChanged, notFound, restoring } from "../../../http/refusals.ts";
import { HighlightParamsSchema, IdParamSchema, shownLibrary } from "../../../http/route-input.ts";
import { saveHighlightNote } from "../core/highlight-note.ts";
import { removeHighlight } from "../core/highlight-removal.ts";
import { createHighlight } from "../core/highlights.ts";
import { registerHighlightsPageRoute } from "./highlights-page-route.ts";
import { savedNoteAnswer } from "./note-routes.ts";

const NO_COMMENT = "The thread the Reader shows has no such comment";

const STALE =
  "The text changed after it was read. Read GET /api/v1/items/{id} again and select the passage again";

const MISMATCH = "selector: it does not match the text of that revision";

const NO_HIGHLIGHT = "No Highlight with this `highlightId` belongs to the Item with this `id`.";

const STALE_NOTE =
  "The note on this Highlight changed after it was read. The answer holds the current note and its revision";

const STALE_REMOVAL =
  "The note on this Highlight changed after it was read, so the Highlight stays. The answer holds it as it is now";

const OWNER = access("owner");

const createHighlightRoute = createRoute({
  method: "post",
  path: "/api/items/{id}/highlights",
  ...gated(OWNER),
  request: { params: IdParamSchema, body: jsonRequest(CreateHighlightRequestSchema) },
  responses: {
    ...accessRefusals(OWNER),
    201: jsonBody(
      HighlightResponseSchema,
      "The Highlight is saved and `attached`, with the id the server chose. `itemRevision` is the Item's `revision` after the save.",
    ),
    200: jsonBody(
      HighlightResponseSchema,
      "The same passage of the same revision was already saved as an attached Highlight; this is that Highlight and nothing changed, so `itemRevision` is the Item's `revision` as it stands.",
    ),
    400: jsonBody(
      z.union([ErrorResponseSchema, SelectorMismatchSchema]),
      `The selector does not match the text of that revision: \`exact\` must stand at \`hint\` (counted in code points) in the text of the target, with the up to ${String(CONTEXT_CODE_POINTS)} code points before it as \`prefix\` and the up to ${String(CONTEXT_CODE_POINTS)} after it as \`suffix\`. Nothing is saved, and \`code\` is \`selector-mismatch\`.`,
    ),
    404: jsonBody(
      ErrorResponseSchema,
      "No Item has this id, or the thread the Reader shows has no comment with the target's `commentId`.",
    ),
    409: jsonBody(
      ErrorResponseSchema,
      "`revision` is not the revision of the target any more, because a refresh or a new Digest changed the text. Nothing is saved. Read `GET /api/v1/items/{id}`, take `highlights.revisions.post` (or `.comments` for a comment) and the text it shows, and select the passage again.",
    ),
    412: libraryChangedResponse("the Highlight is not saved."),
    503: restoringResponse("the Highlight is not saved."),
  },
});

const saveHighlightNoteRoute = createRoute({
  method: "put",
  path: "/api/items/{id}/highlights/{highlightId}/note",
  ...gated(OWNER),
  request: { params: HighlightParamsSchema, body: jsonRequest(SaveNoteRequestSchema) },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      NoteResponseSchema,
      "The note on the Highlight as this write left it, with the next `revision`, and `itemRevision`, the Item's `revision` after the save. An empty or whitespace-only `body` removes the note: `body` is then null and both revisions still advance. A repeat of the save that made the current note changes nothing and gets the same `note`.",
    ),
    404: jsonBody(ErrorResponseSchema, NO_HIGHLIGHT),
    409: jsonBody(
      NoteConflictSchema,
      "`revision` is not the revision of this note any more. Nothing is saved. `note` holds the current note and revision. A Highlight that never had a note has revision 0.",
    ),
    412: libraryChangedResponse("the note is not saved."),
    503: restoringResponse("the note is not saved."),
  },
});

const removeHighlightRoute = createRoute({
  method: "delete",
  path: "/api/items/{id}/highlights/{highlightId}",
  ...gated(OWNER),
  request: { params: HighlightParamsSchema, body: jsonRequest(RemoveHighlightRequestSchema) },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      RevisedItemSchema,
      "The Highlight, its note and its search entry are removed, and `itemRevision` is the Item's `revision` after the removal. A second delete of the same ids answers 404.",
    ),
    404: jsonBody(ErrorResponseSchema, NO_HIGHLIGHT),
    409: jsonBody(
      HighlightConflictSchema,
      "`noteRevision` is not the revision of the note on this Highlight any more. Nothing is removed. `highlight` holds the Highlight with its current note.",
    ),
    412: libraryChangedResponse("the Highlight is not removed."),
  },
});

export function registerHighlightRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(createHighlightRoute, async (c) => {
    const created = await createHighlight(
      ports,
      c.req.valid("param").id,
      c.req.valid("json"),
      shownLibrary(c),
    );

    switch (created.kind) {
      case "no-item":
        return notFound(c);
      case "no-comment":
        return c.json({ error: NO_COMMENT }, 404);
      case "stale":
        return c.json({ error: STALE }, 409);
      case "mismatch":
        return c.json({ error: MISMATCH, code: SELECTOR_MISMATCH }, 400);
      case "existing":
        return c.json({ highlight: created.highlight, itemRevision: created.itemRevision }, 200);
      case "created":
        return c.json({ highlight: created.highlight, itemRevision: created.itemRevision }, 201);
      case "restoring":
        return restoring(c);
      case "library-changed":
        return libraryChanged(c);
      default:
        return created satisfies never;
    }
  });

  app.openapi(removeHighlightRoute, async (c) => {
    const { id, highlightId } = c.req.valid("param");

    const removed = await removeHighlight(
      ports.db,
      { itemId: id, highlightId },
      c.req.valid("json").noteRevision,
      shownLibrary(c),
    );

    switch (removed.kind) {
      case "removed":
        return c.json({ itemRevision: removed.itemRevision }, 200);
      case "stale":
        return c.json({ error: STALE_REMOVAL, highlight: removed.highlight }, 409);
      case "no-highlight":
        return notFound(c);
      case "library-changed":
        return libraryChanged(c);
      default:
        return removed satisfies never;
    }
  });

  app.openapi(saveHighlightNoteRoute, async (c) => {
    const { id, highlightId } = c.req.valid("param");

    const saved = await saveHighlightNote(
      ports.db,
      { itemId: id, highlightId },
      c.req.valid("json"),
      shownLibrary(c),
    );

    return savedNoteAnswer(c, saved, STALE_NOTE);
  });

  registerHighlightsPageRoute(app, ports);
}
