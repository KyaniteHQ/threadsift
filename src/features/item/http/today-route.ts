import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "zod";

import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import { parseSavedCursor } from "../../../core/contract/item-cursor.ts";
import { PAGE_SIZE } from "../../../core/contract/paging.ts";
import { TodayReadResponseSchema } from "../../../core/contract/today-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { isClosed } from "../../../core/kernel/restore-hold.ts";
import { access } from "../../../http/access.ts";
import { accessNote, accessRefusals, jsonBody, restoringResponse } from "../../../http/openapi.ts";
import { restoring } from "../../../http/refusals.ts";
import { cursorParam } from "../../../http/route-input.ts";
import { readToday } from "../core/today-page.ts";

const TodayQuerySchema = z.object({ cursor: cursorParam(parseSavedCursor) });

const OWNER = access("owner", { cache: "no-store" });

const todayRoute = createRoute({
  method: "get",
  path: "/api/today",
  middleware: OWNER,
  description: `The data of the Today page. ${accessNote(OWNER)} The first read of a UTC day with no \`cursor\` records that day's older Item, so this read writes.`,
  request: { query: TodayQuerySchema },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      TodayReadResponseSchema,
      `One page of at most ${String(PAGE_SIZE)} \`items\` saved since 00:00 UTC of the current day, newest saved first, each with its Source, its title (the Digest's clean title, else the fetched one, else null), its Summary (null before a Digest) and its saved date. \`next\` is the \`cursor\` of the following page, or null on the last page; send it unchanged. The day is read again at each request, so a page read after 00:00 UTC answers the new day. \`first\` is present only when the request has no \`cursor\`: \`saved\` is the number of Items saved that day, and \`older\` is the one older Item of the day, or null when none is eligible. An Item is eligible when it was saved before the day, stores text or a thread or a repository (a link-only Item is never picked), has no reading progress or less than 100 percent, and was not the older Item of the previous UTC day. The pick is the eligible Item never picked, then the one picked longest ago, then the oldest saved, then the lowest id. The first read of the day stores the pick in one statement that holds only while no Item holds the day, so a repeated read, a retry and a second browser get the same Item. A pick that was deleted is replaced on the next read, and a pick that reaches 100 percent stays until the day ends.`,
    ),
    400: jsonBody(ErrorResponseSchema, "`cursor` is malformed: not `<saved date>.<id>`."),
    503: restoringResponse("no older Item is picked."),
  },
});

export function registerTodayRoute(app: OpenAPIHono, ports: Ports): void {
  app.openapi(todayRoute, async (c) => {
    const { cursor = null } = c.req.valid("query");
    const read = await readToday(ports.db, cursor, Date.now());

    if (isClosed(read)) return restoring(c);

    const { first, ...page } = read;

    return c.json(first === null ? page : { ...page, first }, 200);
  });
}
