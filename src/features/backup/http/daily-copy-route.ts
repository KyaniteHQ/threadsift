import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import {
  COPY_OVERDUE_MS,
  DailyCopySchema,
  GOOD_COPIES_KEPT,
} from "../../../core/contract/daily-copy-contract.ts";
import { DAY_MS } from "../../../core/contract/time-units.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { accessNote, accessRefusals, jsonBody } from "../../../http/openapi.ts";
import { dailyCopyStatus } from "../core/daily-copy-status.ts";

const OWNER = access("owner");

const OVERDUE_DAYS = String(COPY_OVERDUE_MS / DAY_MS);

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
      `How the daily copy to the owner's bucket goes. \`not-set-up\` lists in \`missing\` the settings that are absent or not usable. \`set-up\` carries \`lastGood\`, the time and the size of the newest copy that the bucket confirmed at its full size, \`problem\`, why the last copy failed: \`refused\` (the bucket refused the key), \`not-restorable\` (a Restore would refuse this export) or \`failed\` (anything else), \`overdue\`, true when the last good copy is more than ${OVERDUE_DAYS} days old, and \`undeleted\`, true when a copy that should be gone is still in the bucket after ${OVERDUE_DAYS} days. The bucket keeps the newest ${String(GOOD_COPIES_KEPT)} good copies.`,
    ),
    ...accessRefusals(OWNER),
  },
});

export function registerDailyCopyRoute(app: OpenAPIHono, { db, config }: Ports): void {
  app.openapi(statusRoute, async (c) => c.json(await dailyCopyStatus(db, config, Date.now()), 200));
}
