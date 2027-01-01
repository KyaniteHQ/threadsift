import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { DailyCopySchema } from "../../../core/contract/daily-copy-contract.ts";
import { REFUSED_ITEMS_SHOWN } from "../../../core/contract/export-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { accessNote, accessRefusals, jsonBody } from "../../../http/openapi.ts";
import { dailyCopyStatus } from "../core/daily-copy-status.ts";

const OWNER = access("owner");

const statusRoute = createRoute({
  method: "get",
  path: "/api/daily-copy",
  middleware: OWNER,
  description: accessNote(
    OWNER,
    " It names no key, address or bucket, and nothing over HTTP starts, lists or reads a copy.",
  ),
  responses: {
    200: jsonBody(
      DailyCopySchema,
      `The Daily copy. \`lastGood\` is the newest copy of this library that the bucket confirmed at its full size and that held an Item or a Waiting link; for a copy of an earlier build that is an estimate. An empty library is not copied: until it holds something again, \`lastGood\` can be a copy from before, \`problem\` is null and \`overdue\` is false. \`problem\` says why the last copy failed: the bucket \`refused\` the key, the export was \`not-restorable\`, it was \`incomplete\`, or it \`failed\` in another way. A Restore of an \`incomplete\` export would leave out a stored text or image, because its file is gone or too large, and \`incompleteItems\` names up to ${String(REFUSED_ITEMS_SHOWN)} Items that hold one. \`undeleted\` is true when no deletion of a copy that newer ones replaced was confirmed for 2 days.`,
    ),
    ...accessRefusals(OWNER),
  },
});

export function registerDailyCopyRoute(app: OpenAPIHono, { db, config }: Ports): void {
  app.openapi(statusRoute, async (c) => c.json(await dailyCopyStatus(db, config, Date.now()), 200));
}
