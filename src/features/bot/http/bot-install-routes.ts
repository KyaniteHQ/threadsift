import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { HTTPException } from "hono/http-exception";

import { CreatedTokenResponseSchema } from "../../../core/contract/access-wire.ts";
import {
  BOT_TOKEN_NAME,
  BotInstallAnswerSchema,
  BotInstallReportSchema,
  BotTokenRequestSchema,
  BotUpdateInputSchema,
  BotUpdateViewSchema,
  botTokenScopes,
} from "../../../core/contract/bot-install-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { signInRequired } from "../../../http/bearer.ts";
import {
  accessNote,
  accessRefusals,
  codeList,
  jsonBody,
  jsonRequest,
} from "../../../http/openapi.ts";
import { sessionIdOf } from "../../../http/session-cookie.ts";
import { callerOf } from "../../../http/token-scopes.ts";
import {
  createBotToken,
  readBotUpdate,
  reportBotInstall,
  saveBotUpdate,
} from "../core/bot-install.ts";

const OWNER = access("owner");

const BOT = access("add");

const ONLY_BOT_TOKEN_REPORTS =
  "Only the agent token that Bot setup created reports the bot's install";

const VIEW_TEXT =
  "The bot release this Instance expects (`expected`), whether the bot installs it by itself (`autoInstall`, `true` when the owner never chose), and the bot's last report with its time in milliseconds since the epoch (`reportedAt`): `unreported`, `current` (it runs the expected release), `waits` (it runs an older release), `ahead` (it runs a newer release, which it keeps), `skill-waits` (it installed the expected release's files and its skill is still the one of `skill`) or `refused` (the files of the expected release did not match its hashes, so the bot installed nothing).";

const reportRoute = createRoute({
  method: "put",
  path: "/api/bot/install",
  middleware: BOT,
  description: accessNote(BOT),
  request: { body: jsonRequest(BotInstallReportSchema) },
  responses: {
    ...accessRefusals(
      BOT,
      ` ${ONLY_BOT_TOKEN_REPORTS}, so the owner's session and every other token are refused too.`,
    ),
    200: jsonBody(
      BotInstallAnswerSchema,
      "The Threadsift bot reports the release of its files (`version`), of its skill (`skill`) and the release it refused because a hash did not match (`refused`), and gets back the release this Instance expects: its tag, the SHA-256 of its `RELEASE.sha256`, which lists the SHA-256 of every file the release installs, and whether the owner lets the bot install it by itself. The report replaces the last one and records its time.",
    ),
  },
});

const tokenRoute = createRoute({
  method: "post",
  path: "/api/settings/bot-token",
  middleware: OWNER,
  description: accessNote(OWNER),
  request: { body: jsonRequest(BotTokenRequestSchema) },
  responses: {
    ...accessRefusals(OWNER),
    201: jsonBody(
      CreatedTokenResponseSchema,
      `A new agent token named ${BOT_TOKEN_NAME} with the scopes ${codeList(botTokenScopes(false))}, or ${codeList(botTokenScopes(true))} when \`read\` is \`true\`, and its value, which is never shown again. The Instance records it, in the same write, as the one token whose install report it accepts, in place of an earlier one. The earlier token stays valid for everything else, so revoke it under Agent tokens in Settings once the bot uses the new one. The token's daily budget is the default.`,
    ),
  },
});

const readRoute = createRoute({
  method: "get",
  path: "/api/settings/bot-update",
  middleware: OWNER,
  description: accessNote(OWNER),
  responses: { ...accessRefusals(OWNER), 200: jsonBody(BotUpdateViewSchema, VIEW_TEXT) },
});

const saveRoute = createRoute({
  method: "put",
  path: "/api/settings/bot-update",
  middleware: OWNER,
  description: accessNote(OWNER),
  request: { body: jsonRequest(BotUpdateInputSchema) },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      BotUpdateViewSchema,
      `The settings after the change. The bot reads \`autoInstall\` at its next report. ${VIEW_TEXT}`,
    ),
  },
});

export function registerBotInstallRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(reportRoute, async (c) => {
    const caller = callerOf(c);

    const answer =
      caller.kind === "token"
        ? await reportBotInstall(ports, caller.id, c.req.valid("json"), Date.now())
        : null;

    if (answer === null) throw new HTTPException(403, { message: `${ONLY_BOT_TOKEN_REPORTS}.` });

    return c.json(answer, 200);
  });
  app.openapi(tokenRoute, async (c) => {
    const created = await createBotToken(ports, sessionIdOf(c) ?? "", c.req.valid("json").read);

    return created === null ? signInRequired(c) : c.json(created, 201);
  });
  app.openapi(readRoute, async (c) => c.json(await readBotUpdate(ports), 200));
  app.openapi(saveRoute, async (c) =>
    c.json(await saveBotUpdate(ports, c.req.valid("json").autoInstall), 200),
  );
}
