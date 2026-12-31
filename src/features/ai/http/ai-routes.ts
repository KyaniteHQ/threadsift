import { createRoute, z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { BOT_TASK_KINDS } from "../../../core/compose/bot-kinds.ts";
import { SETTINGS_CHANGED } from "../../../core/contract/ai-contract.ts";
import {
  AiSettingsInputSchema,
  AiSettingsViewSchema,
  AiSaveResponseSchema,
  LanguageSettingSchema,
  VerifyResultSchema,
} from "../../../core/contract/ai-settings-contract.ts";
import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import {
  VERIFY_WAIT_MS,
  GROK_BOT_FIRST,
  GROK_BOT_IN_FLIGHT,
  GrokBotUnreadySchema,
} from "../../../core/contract/grok-bot-contract.ts";
import { SECOND_MS } from "../../../core/contract/time-units.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import {
  accessRefusals,
  gated,
  jsonBody,
  jsonRequest,
  restoringResponse,
} from "../../../http/openapi.ts";
import { restoring } from "../../../http/refusals.ts";
import { readAiSettings, saveAiSettings, saveReadingLanguage } from "../core/ai-settings.ts";
import { verifyProvider } from "../core/bot-verify.ts";

const OWNER = access("owner");

const readRoute = createRoute({
  method: "get",
  path: "/api/settings/ai",
  ...gated(OWNER),
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      AiSettingsViewSchema,
      "The saved Provider, or `null` when none is chosen, and the Providers this Instance offers.",
    ),
  },
});

const saveRoute = createRoute({
  method: "put",
  path: "/api/settings/ai",
  ...gated(OWNER),
  request: { body: jsonRequest(AiSettingsInputSchema) },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      AiSaveResponseSchema,
      "Settings or a safe refusal category. No secret is returned. A Provider that `GET /api/settings/ai` does not list in `providers` is never saved.",
    ),
    400: jsonBody(
      z.union([ErrorResponseSchema, GrokBotUnreadySchema]),
      "The Provider is not in `providers` of `GET /api/settings/ai`, such as `claude-code` on Cloudflare; the CLI has no recommendation to select (`error: recommendation-unavailable`); or the Provider is `grok-bot` and the Grok Bot settings are not saved (`code: not-configured`) or the Instance has no sealing key (`code: secret-missing`) or the sealing key cannot open their key (`code: unreadable`). Nothing is saved and no Digest job is queued.",
    ),
    409: jsonBody(
      ErrorResponseSchema,
      `The settings changed while this save was prepared (\`error: ${SETTINGS_CHANGED}\`). Nothing from this save was written; send it again.`,
    ),
    503: restoringResponse("the settings are not saved and no Digest job is queued."),
  },
});

const languageRoute = createRoute({
  method: "put",
  path: "/api/settings/ai/language",
  ...gated(OWNER),
  request: { body: jsonRequest(LanguageSettingSchema) },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      LanguageSettingSchema,
      "The new language. It applies to Items digested from now on; no Item is digested again.",
    ),
    503: restoringResponse("the language is not saved."),
  },
});

const verifyRoute = createRoute({
  method: "post",
  path: "/api/settings/ai/verify",
  ...gated(OWNER),
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      VerifyResultSchema,
      `The verified Digest or a safe refusal category. With \`grok-bot\` as the Provider the request waits for the bot's answer for up to ${String(VERIFY_WAIT_MS / SECOND_MS)} seconds, then answers \`timeout\` and closes the task. It answers \`bot-error\` when the bot took the task and reported an error, and \`bot-busy\` when the bot already holds ${String(GROK_BOT_IN_FLIGHT)} unanswered tasks, so none was sent. It answers \`${SETTINGS_CHANGED}\` when the settings of the Grok Bot or the Provider were saved during the test.`,
    ),
    503: restoringResponse("no verification runs."),
  },
});

export function registerAiRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(readRoute, async (c) => c.json(await readAiSettings(ports), 200));
  app.openapi(saveRoute, async (c) => {
    const saved = await saveAiSettings(ports, c.req.valid("json"));

    switch (saved.kind) {
      case "saved":
        return c.json(saved.view, 200);
      case "refused":
        return c.json(saved, 200);
      case "provider-not-offered":
        return c.json({ error: "This Instance does not offer that Provider" }, 400);
      case "recommendation-unavailable":
        return c.json({ error: "recommendation-unavailable" }, 400);
      case "bot-first":
        return c.json({ error: GROK_BOT_FIRST, code: saved.code } as const, 400);
      case "changed":
        return c.json({ error: SETTINGS_CHANGED }, 409);
      case "restoring":
        return restoring(c);
      default:
        return saved satisfies never;
    }
  });
  app.openapi(languageRoute, async (c) => {
    const saved = await saveReadingLanguage(ports, c.req.valid("json").language);

    return "kind" in saved ? restoring(c) : c.json(saved, 200);
  });
  app.openapi(verifyRoute, async (c) => {
    const verified = await verifyProvider(ports, BOT_TASK_KINDS.sample, c.req.raw.signal);

    return verified.kind === "restoring" ? restoring(c) : c.json(verified, 200);
  });
}
