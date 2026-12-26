import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { LibraryChangedSchema } from "../../../core/contract/error-wire.ts";
import {
  MICROS_PER_USD,
  X_API_POST_MICROS,
  X_API_USAGE_READ_MICROS,
  X_API_USER_MICROS,
  XApiLimitsWriteSchema,
  XApiLimitsConflictSchema,
  XApiSaveResponseSchema,
  XApiSettingsViewSchema,
  XApiTokenInputSchema,
  XApiVerifyResultSchema,
} from "../../../core/contract/x-api-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import {
  jsonBody,
  jsonRequest,
  accessNote,
  accessRefusals,
  restoringResponse,
} from "../../../http/openapi.ts";
import { restoring, libraryChanged } from "../../../http/refusals.ts";
import {
  readXApiSettings,
  removeXApiToken,
  saveXApiLimits,
  saveXApiToken,
  verifyXApiToken,
} from "../core/x-api-token.ts";
import { checkNow } from "../core/x-check.ts";

const OWNER = access("owner");

const PATH = "/api/settings/x-api";

const usd = (micros: number) => (micros / MICROS_PER_USD).toFixed(3);

const VIEW = [
  "The state of the X API Bearer token: `no-sealing-key` when the Instance has no usable sealing key, `none`, `saved`, or `unreadable` when the sealing key does not open the saved token.",
  "The spend limit for each Item on each UTC day and the one for each UTC day, in millionths of a US dollar.",
  "What the counter holds for today (UTC): the counted micro-dollars, posts and users.",
  `Posts and users count at X's prices of ${usd(X_API_POST_MICROS)} USD a post and ${usd(X_API_USER_MICROS)} USD a user.`,
  `Each Verify and daily usage read counts ${usd(X_API_USAGE_READ_MICROS)} USD, unless X refuses it with a 4xx.`,
  "The counter counts every post and user an answer returned, so it can be above X's bill, which normally counts a resource once a UTC day.",
  "No token is returned.",
].join(" ");

const readRoute = createRoute({
  method: "get",
  path: PATH,
  middleware: OWNER,
  description: accessNote(OWNER),
  responses: { ...accessRefusals(OWNER), 200: jsonBody(XApiSettingsViewSchema, VIEW) },
});

const saveRoute = createRoute({
  method: "put",
  path: PATH,
  middleware: OWNER,
  description: accessNote(OWNER),
  request: { body: jsonRequest(XApiTokenInputSchema) },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      XApiSaveResponseSchema,
      "The settings after the Bearer token is saved or replaced, sealed like the other secrets, or the refusal `secret-missing` when the Instance has no usable sealing key. With a token saved and no ready Grok Bot, `auto` reads X links through the X API, which can spend the owner's X credit.",
    ),
  },
});

const removeRoute = createRoute({
  method: "delete",
  path: PATH,
  middleware: OWNER,
  description: accessNote(OWNER),
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      XApiSettingsViewSchema,
      "The settings after the token is removed. The limits and the counter stay. Removing when none is saved also succeeds.",
    ),
  },
});

const limitsRoute = createRoute({
  method: "put",
  path: `${PATH}/limits`,
  middleware: OWNER,
  description: accessNote(OWNER),
  request: { body: jsonRequest(XApiLimitsWriteSchema) },
  responses: {
    ...accessRefusals(OWNER),
    409: jsonBody(
      XApiLimitsConflictSchema,
      "The stored limits changed since the supplied previous limits. Review the current limits before saving again.",
    ),
    200: jsonBody(
      XApiSettingsViewSchema,
      "The settings after the limits are saved. A read that waited for the next UTC day tries again at once. A read sends no request whose worst case could pass what is left of the Item's limit for the UTC day or of the limit for the UTC day.",
    ),
  },
});

const verifyRoute = createRoute({
  method: "post",
  path: `${PATH}/verify`,
  middleware: OWNER,
  description: accessNote(OWNER),
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      XApiVerifyResultSchema,
      `The credit balance in US dollars from X's \`GET /2/usage/credits\`, which reads no post, or a safe refusal. The read counts at most ${usd(X_API_USAGE_READ_MICROS)} USD against the UTC day limit, and \`day-limit\` refuses it when the limit has no room for it. X's own 401 is a refusal inside this 200, so it never signs the owner out.`,
    ),
  },
});

const checkRoute = createRoute({
  method: "post",
  path: `${PATH}/check`,
  middleware: OWNER,
  description: accessNote(OWNER),
  responses: {
    ...accessRefusals(OWNER),
    503: restoringResponse("Check now cannot start."),
    412: jsonBody(
      LibraryChangedSchema,
      "Restore replaced the library during Check now. Read the settings again and retry.",
    ),
    200: jsonBody(
      XApiSettingsViewSchema,
      "The settings after a Check now request. The run asks X about the stored X posts with its plain lookup, 100 ids a request, for about 20 seconds, and a later tick finishes it when the process stopped. When another application of the Daily check holds the lease, the run is recorded as running with nothing looked at, and a later scheduled run continues it. Each request reserves its worst case against the daily check limit and never against the reading limit. A request that does not fit ends the run with the reason `over-limit`, keeps the removals found before, and the next Check now continues after the last post checked unless Restore replaced the library. A replacement ends both runs. The next scheduled check covers the restored library within the remaining daily limit. A removed post leaves no author, date, derived data, Topic overview text, open Proposal or ready Export of its Item. The `check.manual` part of the answer shows the latest manual run and `check.scheduled` the daily check.",
    ),
  },
});

export function registerXApiRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(readRoute, async (c) => c.json(await readXApiSettings(ports), 200));
  app.openapi(saveRoute, async (c) => c.json(await saveXApiToken(ports, c.req.valid("json")), 200));
  app.openapi(removeRoute, async (c) => c.json(await removeXApiToken(ports), 200));
  app.openapi(limitsRoute, async (c) => {
    const result = await saveXApiLimits(ports, c.req.valid("json"));
    return "reason" in result ? c.json(result, 409) : c.json(result, 200);
  });
  app.openapi(checkRoute, async (c) => {
    const refusal = await checkNow(ports, Date.now());
    if (refusal === "restoring") return restoring(c);
    if (refusal === "library-changed") return libraryChanged(c);
    return c.json(await readXApiSettings(ports), 200);
  });
  app.openapi(verifyRoute, async (c) =>
    c.json(await verifyXApiToken(ports, c.req.raw.signal), 200),
  );
}
