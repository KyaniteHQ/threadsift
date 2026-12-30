import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Context } from "hono";

import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import {
  NoteConflictSchema,
  NoteResponseSchema,
  SaveNoteRequestSchema,
} from "../../../core/contract/note-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import {
  accessNote,
  accessRefusals,
  jsonBody,
  jsonRequest,
  libraryChangedResponse,
  restoringResponse,
} from "../../../http/openapi.ts";
import { libraryChanged, notFound, restoring } from "../../../http/refusals.ts";
import { IdParamSchema, shownLibrary } from "../../../http/route-input.ts";
import { saveNote } from "../core/notes.ts";
import type { SavedNote } from "../core/notes.ts";

const STALE =
  "The Note changed after it was read. The answer holds the current Note and its revision";

const OWNER = access("owner");

const saveNoteRoute = createRoute({
  method: "put",
  path: "/api/items/{id}/note",
  middleware: OWNER,
  description: accessNote(OWNER, " An agent token reads the Note in `GET /api/v1/items/{id}`."),
  request: { params: IdParamSchema, body: jsonRequest(SaveNoteRequestSchema) },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      NoteResponseSchema,
      "The Note as this write left it, with the next `revision`, and `itemRevision`, the Item's `revision` after the save. An empty or whitespace-only `body` clears the Note: `body` is then null and both revisions still advance.",
    ),
    404: jsonBody(ErrorResponseSchema, "No Item has this id."),
    409: jsonBody(
      NoteConflictSchema,
      "`revision` is not the Note's revision any more. Nothing is saved. `note` holds the current Note and revision: send the text again with that revision to replace it. A Note that was never saved has revision 0.",
    ),
    412: libraryChangedResponse("the Note is not saved."),
    503: restoringResponse("the Note is not saved."),
  },
});

export function savedNoteAnswer(c: Context, saved: SavedNote, stale: string) {
  switch (saved.kind) {
    case "not-found":
      return notFound(c);
    case "stale":
      return c.json({ error: stale, note: saved.note }, 409);
    case "saved":
      return c.json({ note: saved.note, itemRevision: saved.itemRevision }, 200);
    case "restoring":
      return restoring(c);
    case "library-changed":
      return libraryChanged(c);
    default:
      return saved satisfies never;
  }
}

export function registerNoteRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(saveNoteRoute, async (c) => {
    const saved = await saveNote(
      ports.db,
      c.req.valid("param").id,
      c.req.valid("json"),
      shownLibrary(c),
    );

    return savedNoteAnswer(c, saved, STALE);
  });
}
