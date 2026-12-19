import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import {
  BOOKMARK_IMPORT,
  BookmarkWindowStateSchema,
  BookmarkWindowWrite,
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
import { readBookmarkWindow, saveBookmarkWindow } from "../core/bookmark-window.ts";

const PATH = `/api/imports/${BOOKMARK_IMPORT}`;

const READER = access("read");

const readWindowRoute = createRoute({
  method: "get",
  path: PATH,
  middleware: READER,
  description: `Read the bookmark window that the Threadsift bot keeps, and its \`updatedAt\` in milliseconds, which the next save sends as \`previousUpdatedAt\`. ${accessNote(READER)}`,
  responses: {
    ...accessRefusals(READER),
    200: jsonBody(
      BookmarkWindowStateSchema,
      "The pages of the window, and when it was last saved.",
    ),
    404: jsonBody(ErrorResponseSchema, "No window is saved."),
  },
});

const WRITER = access("add");

const saveWindowRoute = createRoute({
  method: "put",
  path: PATH,
  middleware: WRITER,
  description: `Save the pages of a clean bookmark run without sending any links. The cursor holds comma-separated post ids and semicolons between pages. Send the revision read at the start as previousUpdatedAt, or null when no window existed. ${accessNote(WRITER)}`,
  request: { body: jsonRequest(BookmarkWindowWrite) },
  responses: {
    ...accessRefusals(WRITER),
    204: { description: "The bookmark window was saved without saving any Items." },
    409: jsonBody(ErrorResponseSchema, "Another run replaced the window. Start a new sync."),
    503: restoringResponse("the window stays as it was."),
  },
});

export function registerBookmarkWindowRoute(app: OpenAPIHono, ports: Ports): void {
  app.openapi(readWindowRoute, async (c) => {
    const found = await readBookmarkWindow(ports.db);

    return found === undefined
      ? c.json({ error: "No bookmark window is saved" }, 404)
      : c.json(found, 200);
  });
  app.openapi(saveWindowRoute, async (c) => {
    const { cursor, previousUpdatedAt } = c.req.valid("json");
    const result = await saveBookmarkWindow(ports.db, cursor, previousUpdatedAt);

    if (result === "restoring") return restoring(c);
    if (result === "stale") {
      return c.json({ error: "Another run replaced the bookmark marker" }, 409);
    }

    return c.body(null, 204);
  });
}
