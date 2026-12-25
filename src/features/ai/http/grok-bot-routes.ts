import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { BOT_TASK_KINDS } from "../../../core/compose/bot-kinds.ts";
import { SETTINGS_CHANGED } from "../../../core/contract/ai-contract.ts";
import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import { groupedNumber } from "../../../core/contract/format.ts";
import {
  GrokBotInUseSchema,
  GrokBotInputSchema,
  GrokBotAddressSchema,
  GrokBotSaveResponseSchema,
  GrokBotTaskTestSchema,
  GrokBotTestSchema,
  GrokBotViewSchema,
  GROK_BOT_IN_FLIGHT,
  botAddressOf,
  GROK_BOT_IN_USE,
  KEY_NEEDED,
  VERIFY_WAIT_MS,
} from "../../../core/contract/grok-bot-contract.ts";
import { HOP_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import { SECRET_INPUT_MAX } from "../../../core/contract/secret-input.ts";
import { SECOND_MS } from "../../../core/contract/time-units.ts";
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
import { pingGrokBot } from "../core/grok-bot-ping.ts";
import { readGrokBot, removeGrokBot, saveGrokBot } from "../core/grok-bot-settings.ts";
import { testGrokBotTask } from "../core/grok-bot-task-test.ts";

const OWNER = access("owner");

const readRoute = createRoute({
  method: "get",
  path: "/api/settings/grok-bot",
  middleware: OWNER,
  description: accessNote(OWNER),
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      GrokBotViewSchema,
      "Whether a Grok Bot is set, its webhook address, and whether its key is saved (`saved`), saved but sealed under another key (`unreadable`), not set (`none`), or whether this Instance has no sealing key (`no-sealing-key`). The key is never returned.",
    ),
  },
});

const saveRoute = createRoute({
  method: "put",
  path: "/api/settings/grok-bot",
  middleware: OWNER,
  description: accessNote(OWNER),
  request: { body: jsonRequest(GrokBotInputSchema) },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      GrokBotSaveResponseSchema,
      "The settings after the save, with the address in its canonical form (an upper-case scheme or host comes back in lower case), or the refusal `secret-missing` when this Instance has no sealing key. Nothing is sent to the bot.",
    ),
    400: jsonBody(
      ErrorResponseSchema,
      `The address is not a public \`https\` address with no credentials, query or fragment (a bare \`?\` or \`#\` counts), the key is longer than ${groupedNumber(SECRET_INPUT_MAX)} characters or holds a character other than printable ASCII (a space, a control character or any non-ASCII character), or no key came with a new address or a key this Instance cannot open. Nothing is saved.`,
    ),
    409: jsonBody(
      ErrorResponseSchema,
      `The settings changed while this save was prepared (\`error: ${SETTINGS_CHANGED}\`). Nothing from this save was written; send it again.`,
    ),
  },
});

const removeRoute = createRoute({
  method: "delete",
  path: "/api/settings/grok-bot",
  middleware: OWNER,
  description: accessNote(OWNER),
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      GrokBotViewSchema,
      "The settings after they are removed. Removing when none are set also succeeds.",
    ),
    409: jsonBody(
      GrokBotInUseSchema,
      "Grok Bot is the Provider (`code: in-use`). Nothing is removed until another Provider is saved.",
    ),
  },
});

const testRoute = createRoute({
  method: "post",
  path: "/api/settings/grok-bot/test",
  middleware: OWNER,
  description: accessNote(OWNER),
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      GrokBotTestSchema,
      `What the saved address and key got back from one ping: \`ok\` (HTTP 200), \`wrong-key\` (401 or 403), \`not-found\` (404), \`bot-error\` (any other status), \`unreachable\`, \`timeout\` (${String(HOP_DEADLINE_MS / SECOND_MS)} seconds), \`refused\` (the saved address fails the address rule, or on the container its name resolves only to non-global addresses), \`not-configured\`, \`secret-missing\` (the Instance has no sealing key) or \`unreadable\` (the sealing key cannot open the saved key). The bot's own 401 is a result inside this 200, so it never signs the owner out. The ping wakes the bot's routine and costs it one run.`,
    ),
  },
});

const taskTestRoute = createRoute({
  method: "post",
  path: "/api/settings/grok-bot/task-test",
  middleware: OWNER,
  description: accessNote(OWNER),
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      GrokBotTaskTestSchema,
      `What one test task got back. The Instance sends the bot the verification Digest task through the saved address and key, and waits up to ${String(VERIFY_WAIT_MS / SECOND_MS)} seconds for its answer. \`ok\` means the bot answered with a readable Digest. \`wrong-key\` (401 or 403), \`unreachable\` (any other refused or failed send), \`send-timeout\` (the send ran out of time before the bot took the task), \`timeout\` (the bot took the task and posted no answer in time), \`refused\` (the saved address fails the address rule), \`not-configured\`, \`secret-missing\`, \`busy\` (the bot already holds ${String(GROK_BOT_IN_FLIGHT)} unanswered tasks, so none was sent), \`bot-error\` (the bot took the task and reported an error) and \`bad-answer\` (the bot's answer was not a readable Digest) say why not. The test costs the bot one run and calls no model of this Instance.`,
    ),
    503: restoringResponse("no test task is sent."),
  },
});

const addressRoute = createRoute({
  method: "get",
  path: "/api/settings/grok-bot/address",
  middleware: OWNER,
  description: accessNote(OWNER),
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      GrokBotAddressSchema,
      "The Instance's public address as the Threadsift bot can use it. `usable` carries the origin. `unset` means THREADSIFT_PUBLIC_ORIGIN is not set. `unusable` means it is set to an address the bot cannot use. An address is usable when it is an https address whose host is a name or an IPv4 address that Grok can reach from the internet: a private or loopback host, a name that is only local and an IPv6 literal are not.",
    ),
  },
});

export function registerGrokBotRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(readRoute, async (c) => c.json(await readGrokBot(ports), 200));
  app.openapi(saveRoute, async (c) => {
    const saved = await saveGrokBot(ports, c.req.valid("json"));

    switch (saved.kind) {
      case "saved":
        return c.json(saved.view, 200);
      case "secret-missing":
        return c.json({ kind: "refused", reason: "secret-missing" } as const, 200);
      case "changed":
        return c.json({ error: SETTINGS_CHANGED }, 409);
      case "key-needed":
        return c.json({ error: KEY_NEEDED }, 400);
      default: {
        const exhaustive: never = saved;

        return exhaustive;
      }
    }
  });
  app.openapi(removeRoute, async (c) => {
    const removed = await removeGrokBot(ports);

    return removed.kind === "removed"
      ? c.json(removed.view, 200)
      : c.json({ error: GROK_BOT_IN_USE, code: "in-use" } as const, 409);
  });
  app.openapi(testRoute, async (c) =>
    c.json({ result: await pingGrokBot(ports, c.req.raw.signal) }, 200),
  );
  app.openapi(addressRoute, (c) => c.json(botAddressOf(ports.config.publicOrigin), 200));
  app.openapi(taskTestRoute, async (c) => {
    const tested = await testGrokBotTask(ports, BOT_TASK_KINDS.sample, c.req.raw.signal);

    return tested.kind === "restoring" ? restoring(c) : c.json({ result: tested.result }, 200);
  });
}
