import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { whatWaits } from "../../../core/compose/what-waits.ts";
import { parseLink } from "../../../core/contract/links.ts";
import { WaitingLinkSchema, WaitingLinksSchema } from "../../../core/contract/waiting-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import {
  isLibraryChanged,
  unlessChangedWhileHeld,
} from "../../../core/library-hold/library-identity.ts";
import { whileOpen } from "../../../core/library-hold/restore-hold.ts";
import { removeWaitingLink } from "../../../core/waiting-links/waiting-rows.ts";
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
import { shownLibrary } from "../../../http/route-input.ts";

const PATH = "/api/waiting-links";

const OWNER = access("owner");

const listRoute = createRoute({
  method: "get",
  path: PATH,
  middleware: OWNER,
  description: `Read the Waiting links, newest first: links that are not in the library, because they did not open. \`state\` is \`unopened\` (not tried yet), \`unreached\` (the site could not be reached), \`no-host\` (no website has the address), \`not-found\` (the page answers 404 or 410) or \`refused\` (the link leads to an address that is not globally reachable). \`nextTryAt\` is null when the Instance does not try the link again by itself; \`POST /api/v1/items\` with the \`url\` tries it now. \`services\` names each service that X reads or Digests wait for, with the most common cause and the number of Items that wait, and \`x-credit\` when the X API credit lasts at most two more weeks at the spend of the last seven days. ${accessNote(OWNER)}`,
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(WaitingLinksSchema, "Every Waiting link, and every service in trouble."),
  },
});

const removeRoute = createRoute({
  method: "delete",
  path: PATH,
  middleware: OWNER,
  description: `Remove the Waiting link of the \`url\` in the body. ${accessNote(OWNER)}`,
  request: { body: jsonRequest(WaitingLinkSchema.pick({ url: true })) },
  responses: {
    ...accessRefusals(OWNER),
    204: noContent("The link does not wait any more, also when it did not wait before."),
    412: libraryChangedResponse("the link still waits."),
    503: restoringResponse("the link still waits."),
  },
});

export function registerWaitingRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(listRoute, async (c) => c.json(await whatWaits(ports.db, Date.now()), 200));

  app.openapi(removeRoute, async (c) => {
    const { normalizedUrl } = parseLink(c.req.valid("json").url);
    const shown = shownLibrary(c);
    const removed = await unlessChangedWhileHeld(
      ports.db,
      shown,
      await whileOpen(() => removeWaitingLink(ports.db, normalizedUrl, shown)),
    );

    if (removed === null) return c.body(null, 204);

    return isLibraryChanged(removed) ? libraryChanged(c) : restoring(c);
  });
}
