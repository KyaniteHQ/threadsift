import { createRoute, z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import {
  BOOKMARK_IMPORT,
  BookmarkMarkerWrite,
  BookmarkWindowSchema,
  ImportNameSchema,
  ImportStateSchema,
} from "../../../core/contract/import-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import {
  jsonBody,
  jsonRequest,
  accessNote,
  accessRefusals,
  restoringResponse,
} from "../../../http/openapi.ts";
import { restoring } from "../../../http/refusals.ts";
import { readImport, saveBookmarkMarker } from "../core/import-cursor.ts";

const NO_IMPORT = "No cursor is saved under this name";

const READER = access("read");

const getImportRoute = createRoute({
  method: "get",
  path: "/api/imports/{name}",
  middleware: READER,
  description: accessNote(READER),
  request: {
    params: z.object({ name: ImportNameSchema }),
  },
  responses: {
    ...accessRefusals(READER),
    200: jsonBody(
      ImportStateSchema,
      "The cursor stored under this name, and its `updatedAt` in milliseconds, which a later call sends as `import.previousUpdatedAt`. Each save gives it a new value, which can run ahead of the clock by 1 ms for each save of the row within one millisecond.",
    ),
    404: jsonBody(ErrorResponseSchema, "There is no cursor under this name."),
  },
});

const WRITER = access("add");

const bookmarkMarkerRoute = createRoute({
  method: "put",
  path: `/api/imports/${BOOKMARK_IMPORT}`,
  middleware: WRITER,
  description: `Save the pages of a clean bookmark run without sending any links. The cursor holds comma-separated post ids and semicolons between pages, or a hyphen for an empty list. Send the revision read at the start as previousUpdatedAt, or null when no window existed. ${accessNote(WRITER)}`,
  request: { body: jsonRequest(BookmarkMarkerWrite) },
  responses: {
    ...accessRefusals(WRITER),
    204: { description: "The bookmark window was saved without saving any Items." },
    409: jsonBody(ErrorResponseSchema, "Another run replaced the marker. Start a new sync."),
    503: restoringResponse("the marker stays as it was."),
  },
});

export function registerImportRoute(app: OpenAPIHono, ports: Ports): void {
  app.openapi(bookmarkMarkerRoute, async (c) => {
    const { cursor, previousUpdatedAt } = c.req.valid("json");
    const result = await saveBookmarkMarker(ports.db, cursor, previousUpdatedAt);
    if (result === "restoring") return restoring(c);
    if (result === "stale") {
      return c.json({ error: "Another run replaced the bookmark marker" }, 409);
    }
    return c.body(null, 204);
  });
  app.openapi(getImportRoute, async (c) => {
    const found = await readImport(ports.db, c.req.valid("param").name);

    if (found === undefined) return c.json({ error: NO_IMPORT }, 404);
    if (found.name === BOOKMARK_IMPORT && !BookmarkWindowSchema.safeParse(found.cursor).success) {
      found.cursor = "-";
    }
    return c.json(ImportStateSchema.parse(found), 200);
  });
}
