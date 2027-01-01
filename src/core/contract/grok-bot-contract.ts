import { z } from "zod";

import { isRefusedHost, resolveUrl } from "./addresses.ts";
import { SETTINGS_CHANGED } from "./ai-contract.ts";
import { HOP_DEADLINE_MS } from "./request-waits.ts";
import { SealedCredentialStateSchema, UnsealedCredentialStateSchema } from "./sealed-credential.ts";
import { HeaderSecretSchema } from "./secret-input.ts";

export const GROK_BOT_PING_KIND = "ping";

export const THREADSIFT_BOT_TEMPLATE_URL = "https://x.ai/bot/oQiF1E7zmx2VTHQTOlyei";

export const GROK_BOT_IN_FLIGHT = 10;

export const SETUP_ROUTINES = ["threadsift-webhook", "threadsift-bookmarks"] as const;

export type SetupRoutine = (typeof SETUP_ROUTINES)[number];

export const AI_TASK_PATH = "/api/ai-tasks/{id}";

const QUERY_OR_FRAGMENT_MARK = /[?#]/u;

const GROK_BOT_ADDRESS_RULE = "a public https address with no credentials, query or fragment";

export function allowedGrokBotUrl(address: string): boolean {
  const url = resolveUrl(address);

  return (
    url?.protocol === "https:" &&
    url.username === "" &&
    url.password === "" &&
    !QUERY_OR_FRAGMENT_MARK.test(address) &&
    !isRefusedHost(url.hostname)
  );
}

export function grokBotAddressOf(address: string): string {
  const trimmed = address.trim();

  return resolveUrl(trimmed)?.href ?? trimmed;
}

export const GrokBotInputSchema = z.object({
  webhookUrl: z
    .string()
    .trim()
    .refine(allowedGrokBotUrl, { error: `must be ${GROK_BOT_ADDRESS_RULE}` }),
  key: HeaderSecretSchema.optional(),
});

export type GrokBotInput = z.infer<typeof GrokBotInputSchema>;

export const GrokBotViewSchema = z.discriminatedUnion("configured", [
  z.object({
    configured: z.literal(false),
    webhookUrl: z.null(),
    key: UnsealedCredentialStateSchema,
  }),
  z.object({
    configured: z.literal(true),
    webhookUrl: z.string(),
    key: SealedCredentialStateSchema.exclude(["none"]),
  }),
]);

export type GrokBotView = z.infer<typeof GrokBotViewSchema>;

const GrokBotRefusedSchema = z.object({
  kind: z.literal("refused"),
  reason: z.enum(["secret-missing"]),
});

export const GrokBotSaveResponseSchema = z.union([GrokBotViewSchema, GrokBotRefusedSchema]);

const GROK_BOT_RESULTS = [
  "ok",
  "wrong-key",
  "not-found",
  "bot-error",
  "unreachable",
  "timeout",
  "refused",
  "not-configured",
  "secret-missing",
  "unreadable",
] as const;

const GrokBotResultSchema = z.enum(GROK_BOT_RESULTS);

export type GrokBotResult = z.infer<typeof GrokBotResultSchema>;

export const GrokBotTestSchema = z.object({ result: GrokBotResultSchema });

const GrokBotTaskResultSchema = z.enum([
  "ok",
  "wrong-key",
  "unreachable",
  "timeout",
  "refused",
  "not-configured",
  "secret-missing",
  "send-timeout",
  "busy",
  "bot-error",
  "bad-answer",
  SETTINGS_CHANGED,
]);

export type GrokBotTaskResult = z.infer<typeof GrokBotTaskResultSchema>;

export const GrokBotTaskTestSchema = z.object({ result: GrokBotTaskResultSchema });

export const GrokBotAddressSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("usable"), origin: z.string() }),
  z.object({ state: z.literal("unset") }),
  z.object({ state: z.literal("unusable") }),
]);

export type GrokBotAddress = z.infer<typeof GrokBotAddressSchema>;

const BOT_HOST = /^[A-Za-z0-9.-]+$/u;

function botReachableOrigin(origin: string): string | null {
  const url = resolveUrl(origin);

  return url !== null &&
    url.protocol === "https:" &&
    BOT_HOST.test(url.hostname) &&
    !isRefusedHost(url.hostname)
    ? url.origin
    : null;
}

export function botAddressOf(configured: string | null): GrokBotAddress {
  if (configured === null) return { state: "unset" };

  const origin = botReachableOrigin(configured);

  return origin === null ? { state: "unusable" } : { state: "usable", origin };
}

export const ERROR_TEXT_MAX = 200;

export const KEY_NEEDED =
  "key: a key is needed when the address is new or the saved key cannot be opened";

export const VERIFY_WAIT_MS = 60_000;

export const VERIFY_DEADLINE_MS = VERIFY_WAIT_MS + HOP_DEADLINE_MS;

export const GROK_BOT_FIRST = "Save an address and key under Grok Bot in Settings first.";

export const GROK_BOT_IN_USE =
  "Can’t remove Grok Bot while it’s the saved provider. Save another provider under AI Provider in Settings first.";

export const GROK_BOT_UNREADY = [
  "secret-missing",
  "unreadable",
  "not-configured",
  "refused",
] as const;

export type GrokBotUnreadyReason = (typeof GROK_BOT_UNREADY)[number];

export const GrokBotUnreadySchema = z.object({
  error: z.string(),
  code: z.enum(["not-configured", "secret-missing", "unreadable"]),
});

export const GrokBotInUseSchema = z.object({
  error: z.string(),
  code: z.literal("in-use"),
});

export interface WebhookBody {
  readonly taskId: number;
  readonly kind: string;
  readonly callbackToken: string;
}
