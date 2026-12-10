import { z } from "zod";

import { DEFAULT_SCOPES } from "./agent-token-contract.ts";
import type { Scope } from "./agent-token-contract.ts";

export const BOT_RELEASE_PREFIX = "bot-v";

export const BOT_RELEASE_ORIGIN = "https://raw.githubusercontent.com";

export const BOT_RELEASE_REPOSITORY = "KyaniteHQ/threadsift";
const RELEASE_DIGITS = 9;
const BotReleaseTagSchema = z
  .string()
  .regex(new RegExp(`^${BOT_RELEASE_PREFIX}(?:0|[1-9][0-9]{0,${RELEASE_DIGITS - 1}})$`, "u"));

export function releaseNumber(tag: string): number {
  return Number(tag.slice(BOT_RELEASE_PREFIX.length));
}

export function releaseSortKey(tag: string): string {
  return String(releaseNumber(tag)).padStart(RELEASE_DIGITS, "0");
}

export const VerifyContextSchema = z
  .strictObject({
    verify: z.literal(true),
    release: BotReleaseTagSchema.optional(),
  })
  .readonly();

export function verifyContext(release?: string): string {
  return JSON.stringify({ verify: true, release } satisfies z.infer<typeof VerifyContextSchema>);
}

export const BotReleaseSchema = z.object({
  tag: BotReleaseTagSchema,
  manifestSha256: z.string().regex(/^[0-9a-f]{64}$/u),
});

export type BotRelease = z.infer<typeof BotReleaseSchema>;

export const BOT_TOKEN_NAME = "Threadsift bot";

export const BotTokenRequestSchema = z.object({ read: z.boolean().default(false) });

export function botTokenScopes(read: boolean): ReadonlyArray<Scope> {
  return read ? DEFAULT_SCOPES : ["add"];
}

export const BotInstallReportSchema = z.object({
  version: BotReleaseTagSchema,
  skill: BotReleaseTagSchema,
  refused: BotReleaseTagSchema.nullable(),
});

export type BotInstallReport = z.infer<typeof BotInstallReportSchema>;

export const BotInstallAnswerSchema = z.object({
  expected: BotReleaseSchema,
  autoInstall: z.boolean(),
});

export type BotInstallAnswer = z.infer<typeof BotInstallAnswerSchema>;

export const BotUpdateInputSchema = z.object({ autoInstall: z.boolean() });

const Reported = { version: BotReleaseTagSchema, reportedAt: z.number().int() };

export const BotStateSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("unreported") }),
  z.object({ state: z.literal("current"), ...Reported }),
  z.object({ state: z.literal("waits"), ...Reported }),
  z.object({ state: z.literal("ahead"), ...Reported }),
  z.object({ state: z.literal("skill-waits"), ...Reported, skill: BotReleaseTagSchema }),
  z.object({ state: z.literal("refused"), ...Reported }),
]);

export type BotState = z.infer<typeof BotStateSchema>;

export const BotUpdateViewSchema = z.object({
  expected: BotReleaseTagSchema,
  autoInstall: z.boolean(),
  bot: BotStateSchema,
});

export type BotUpdateView = z.infer<typeof BotUpdateViewSchema>;
