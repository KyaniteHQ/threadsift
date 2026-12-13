import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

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
import { jsonBody, jsonRequest, accessNote, accessRefusals } from "../../../http/openapi.ts";
import {
  readXApiSettings,
  removeXApiToken,
  saveXApiLimits,
  saveXApiToken,
  verifyXApiToken,
} from "../core/x-api-token.ts";
import { CHECK_NOW_LIMITS, checkNow } from "../core/x-check.ts";

const OWNER = access("owner");

const PATH = "/api/settings/x-api";

const usd = (micros: number) => (micros / MICROS_PER_USD).toFixed(3);

const VIEW = [
  "Whether an X API Bearer token is saved, missing or unreadable, and whether this Instance has a usable sealing key.",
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
      "The settings after the limits are saved. A read sends no request whose worst case could pass what is left of the Item's limit for the UTC day or of the limit for the UTC day.",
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
    200: jsonBody(
      XApiSettingsViewSchema,
      `The settings after Check now has started a run, or continued the one that stopped on the reason \`over-limit\`. The run asks X about the stored X posts with its plain lookup, at most ${String(CHECK_NOW_LIMITS.ids)} ids a request: first the root post of every Item, then the posts that Items quote, reply with or follow up with. It asks about the posts stored when it started, in that order, and keeps in the database the posts it has still to ask about and each answer until its withdrawals are applied, so it asks X about each post once. It runs for about ${String(CHECK_NOW_LIMITS.seconds)} seconds. Before each request it shortens the request until the withdrawals that its posts could cause fit what is left of one invocation's ${String(CHECK_NOW_LIMITS.withdrawals)} withdrawals and ${String(CHECK_NOW_LIMITS.queries)} database queries, and it stops when not even one post fits. The exception is one post whose own withdrawals pass that bound: it is asked about alone when the invocation has withdrawn nothing yet, and later ticks apply the rest of its withdrawals. A later tick finishes the run. Each request reserves its worst case against the daily check limit and never against the reading limit; a request that does not fit ends the run with the reason \`over-limit\`, keeps the removals found before, and the next Check now continues with the posts not yet asked about. A removed post leaves no author, date, derived data, Topic overview text, open Proposal or ready Export of its Item. The \`check.manual\` part of the answer shows this run and \`check.scheduled\` the daily check.`,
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
    await checkNow(ports, Date.now());
    return c.json(await readXApiSettings(ports), 200);
  });
  app.openapi(verifyRoute, async (c) =>
    c.json(await verifyXApiToken(ports, c.req.raw.signal), 200),
  );
}
