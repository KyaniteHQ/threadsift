import { type OpenAPIHono, createRoute, z } from "@hono/zod-openapi";

import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import {
  BOOKMARK_IMPORT,
  BookmarkMarkerWrite,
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
import { readImport, saveImport } from "../core/import-cursor.ts";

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
    const stored = await readImport(ports.db, BOOKMARK_IMPORT);
    const conflict = { error: "Another run replaced the bookmark marker" };

    if ((stored?.updatedAt ?? null) !== previousUpdatedAt) return c.json(conflict, 409);

    const guard =
      stored === undefined
        ? { previous: null }
        : { previous: stored.cursor, previousUpdatedAt: stored.updatedAt };
    const saved = await saveImport(ports.db, { name: BOOKMARK_IMPORT, cursor, ...guard });
    if (saved !== null && "kind" in saved) return restoring(c);
    return saved?.cursor === cursor ? c.body(null, 204) : c.json(conflict, 409);
  });
  app.openapi(getImportRoute, async (c) => {
    const found = await readImport(ports.db, c.req.valid("param").name);

    return found === undefined ? c.json({ error: NO_IMPORT }, 404) : c.json(found, 200);
  });
}
