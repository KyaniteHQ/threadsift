import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { dismissNotice } from "../../../core/compose/library-notices.ts";
import { whatWaits } from "../../../core/compose/what-waits.ts";
import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import { DismissNoticeSchema } from "../../../core/contract/notice-contract.ts";
import { PAGE_SIZE } from "../../../core/contract/paging.ts";
import { WaitingLinkSchema, WaitingReadSchema } from "../../../core/contract/waiting-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import {
  isLibraryChanged,
  unlessChangedWhileHeld,
} from "../../../core/library-hold/library-identity.ts";
import { whileOpen } from "../../../core/library-hold/restore-hold.ts";
import { removeWaitingLink, waitingPageAfter } from "../../../core/waiting-links/waiting-rows.ts";
import { access } from "../../../http/access.ts";
import {
  accessNote,
  accessRefusals,
  jsonBody,
  jsonRequest,
  libraryChangedResponse,
  noContent,
  restoringResponse,
} from "../../../http/openapi.ts";
import { libraryChanged, restoring } from "../../../http/refusals.ts";
import { WaitingQuerySchema, shownLibrary } from "../../../http/route-input.ts";
import { sessionIdOf } from "../../../http/session-cookie.ts";

const PATH = "/api/waiting-links";

const LINK_CHANGED = "The Waiting link changed after the caller read it. Read it again";

const OWNER = access("owner");

const listRoute = createRoute({
  method: "get",
  path: PATH,
  middleware: OWNER,
  description: `Read one page of at most ${String(PAGE_SIZE)} Waiting links, newest first: links that are not in the library, because they did not open. \`state\` is \`unopened\` (not tried yet), \`unreached\` (the site could not be reached), \`no-host\` (no website has the address), \`not-found\` (the page answers 404 or 410) or \`refused\` (the link leads to an address that is not globally reachable). \`nextTryAt\` is null when the Instance does not try the link again by itself; \`POST /api/v1/items\` with the \`url\` tries it now. \`claim\` is another one after each save and each try of the link. \`next\` is the \`cursor\` of the following page, or null on the last page; send it unchanged. A link that is added or removed between two page reads makes the following page neither repeat nor skip another link. The other fields are present only when the request has no \`cursor\`. \`total\` is the number of all Waiting links, and \`triesAgain\` is true when the Instance tries at least one of them again by itself. \`services\` names each service that X reads or Digests wait for, with the most common cause and the number of Items that wait, and \`x-credit\` when the X API credit lasts at most two more weeks at the spend of the last seven days. \`notices\` says what else the owner has to know: background work that stopped, a key that cannot be opened, a Daily copy or a check that fails, a text that storage lost, posts that the daily check removed and new access. A notice with an \`at\` stays until \`POST /api/library-notices/dismiss\` names it; the others end with their cause. ${accessNote(OWNER)}`,
  request: { query: WaitingQuerySchema },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      WaitingReadSchema,
      "One page of Waiting links. The first page also carries every service in trouble and every notice.",
    ),
    400: jsonBody(ErrorResponseSchema, "`cursor` is not a `next` that a page answers with."),
  },
});

const dismissRoute = createRoute({
  method: "post",
  path: "/api/library-notices/dismiss",
  middleware: OWNER,
  description: `Dismiss a notice of \`GET /api/waiting-links\`, with the \`at\` it was shown with, so a later one of its kind shows again. \`tidied\` and \`corrected\` dismiss a run of \`GET /api/tidyings\`, with its \`id\` as \`at\`. ${accessNote(OWNER)}`,
  request: { body: jsonRequest(DismissNoticeSchema) },
  responses: {
    ...accessRefusals(OWNER),
    204: noContent("The notice is dismissed."),
  },
});

const removeRoute = createRoute({
  method: "delete",
  path: PATH,
  middleware: OWNER,
  description: `Remove the Waiting link of the \`url\` in the body, when it still has the \`claim\` it was read with. ${accessNote(OWNER)}`,
  request: { body: jsonRequest(WaitingLinkSchema.pick({ url: true, claim: true })) },
  responses: {
    ...accessRefusals(OWNER),
    204: noContent("The link does not wait any more, also when it did not wait before."),
    409: jsonBody(
      ErrorResponseSchema,
      "The link was saved or tried again after it was read, and still waits.",
    ),
    412: libraryChangedResponse("the link still waits."),
    503: restoringResponse("the link still waits."),
  },
});

export function registerWaitingRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(listRoute, async (c) => {
    const { cursor } = c.req.valid("query");

    return c.json(
      cursor === undefined
        ? await whatWaits(ports, sessionIdOf(c), Date.now())
        : await waitingPageAfter(ports.db, cursor),
      200,
    );
  });

  app.openapi(dismissRoute, async (c) => {
    await dismissNotice(ports.db, c.req.valid("json"));

    return c.body(null, 204);
  });

  app.openapi(removeRoute, async (c) => {
    const link = c.req.valid("json");
    const shown = shownLibrary(c);
    const removed = await unlessChangedWhileHeld(
      ports.db,
      shown,
      await whileOpen(() => removeWaitingLink(ports.db, link, shown)),
    );

    if (removed === "removed") return c.body(null, 204);
    if (removed === "changed") return c.json({ error: LINK_CHANGED }, 409);

    return isLibraryChanged(removed) ? libraryChanged(c) : restoring(c);
  });
}
