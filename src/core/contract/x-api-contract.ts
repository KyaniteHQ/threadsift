import { z } from "zod";

import { SealedCredentialStateSchema } from "./sealed-credential.ts";
import { HeaderSecretSchema } from "./secret-input.ts";
import { HOUR_MS } from "./time-units.ts";
import { WholeCount } from "./whole-count.ts";

export const X_READER_API = "x-api";

export const X_API_ORIGIN = "https://api.x.com";

export const X_API_PROBLEMS = `${X_API_ORIGIN}/2/problems/`;

export const MICROS_PER_USD = 1_000_000;

export const X_API_POST_MICROS = 5000;

export const X_API_USER_MICROS = 10_000;

export const X_API_MEDIA_MICROS = 5000;

export const X_MEDIA_MAX = 4;

export const X_API_USAGE_READ_MICROS = 200_000;

const X_REFERENCE_TYPES = 3;

export const X_API_LOOKUP_WORST = {
  posts: 1 + X_REFERENCE_TYPES,
  users: 1 + X_REFERENCE_TYPES,
  media: (1 + X_REFERENCE_TYPES) * X_MEDIA_MAX,
} as const;

export const X_API_ITEM_LIMIT_MICROS = 1_000_000;

export const X_API_DAY_LIMIT_MICROS = 3_000_000;

export const X_API_CHECK_LIMIT_MICROS = 5_000_000;

export const X_API_BATCH_ID_MICROS = 1000;

export const X_CHECK_RETRY_MS = HOUR_MS;

export const X_API_CHECK_LIMIT_MAX_MICROS = 100_000_000;

export const X_API_ITEM_LIMIT_MIN_MICROS = resourcesMicros(X_API_LOOKUP_WORST);

export const X_API_DAY_LIMIT_MIN_MICROS = X_API_USAGE_READ_MICROS + X_API_ITEM_LIMIT_MIN_MICROS;

export const X_API_ITEM_LIMIT_MAX_MICROS = 10_000_000;

export const X_API_DAY_LIMIT_MAX_MICROS = 100_000_000;

export const XApiTokenInputSchema = z.object({ token: HeaderSecretSchema });

export type XApiTokenInput = z.infer<typeof XApiTokenInputSchema>;

export const XApiLimitsInputSchema = z
  .object({
    checkLimitMicros: z.number().int().min(X_API_POST_MICROS).max(X_API_CHECK_LIMIT_MAX_MICROS),
    itemLimitMicros: z
      .number()
      .int()
      .min(X_API_ITEM_LIMIT_MIN_MICROS)
      .max(X_API_ITEM_LIMIT_MAX_MICROS),
    dayLimitMicros: z
      .number()
      .int()
      .min(X_API_DAY_LIMIT_MIN_MICROS)
      .max(X_API_DAY_LIMIT_MAX_MICROS),
  })
  .refine(({ itemLimitMicros, dayLimitMicros }) => dayLimitMicros >= itemLimitMicros, {
    error: "dayLimitMicros must be at least itemLimitMicros",
    path: ["dayLimitMicros"],
  });

export type XApiLimits = z.infer<typeof XApiLimitsInputSchema>;

export const XApiLimitsWriteSchema = XApiLimitsInputSchema.safeExtend({
  previous: z.object({
    checkLimitMicros: WholeCount,
    itemLimitMicros: WholeCount,
    dayLimitMicros: WholeCount,
  }),
});

export type XApiLimitsWrite = z.infer<typeof XApiLimitsWriteSchema>;

export function batchNeedMicros(posts: number): number {
  return posts * X_API_BATCH_ID_MICROS + 2 * X_API_USAGE_READ_MICROS;
}

export function postsPaidBy(micros: number): number {
  return Math.max(0, Math.floor((micros - batchNeedMicros(0)) / X_API_BATCH_ID_MICROS));
}

export function maxSpendBefore(limitMicros: number, worstMicros: number): number {
  return limitMicros - worstMicros;
}

const X_API_REFUSALS = [
  "secret-missing",
  "not-configured",
  "api-key-rejected",
  "api-not-enrolled",
  "api-ip-blocked",
  "api-out-of-credits",
  "api-rate-limited",
  "api-refused",
  "api-unreachable",
  "api-answer-refused",
] as const;

export type XApiRefusal = (typeof X_API_REFUSALS)[number];

const X_CHECK_STATES = ["never", "running", "done", "failed"] as const;

export const X_CHECK_ROW_STATES = ["claimed", "running", "done", "failed"] as const;

export const X_CHECK_TRIGGERS = ["schedule", "manual"] as const;

export const X_CHECK_SLICES = ["all", "old", "recent"] as const;

export const X_CHECK_FAILURES = [
  "over-limit",
  "timed-out",
  "job-failed",
  "job-conflict",
  "upload-refused",
  "upload-expired",
  "download-expired",
  "download-failed",
  "result-unreadable",
  ...X_API_REFUSALS,
] as const;

export type XCheckFailure = (typeof X_CHECK_FAILURES)[number];

const XCheckRunViewSchema = z.object({
  state: z.enum(X_CHECK_STATES),
  endedAt: WholeCount.nullable(),
  slice: z.enum(X_CHECK_SLICES),
  ids: WholeCount,
  looked: WholeCount,
  removed: WholeCount,
  refreshed: WholeCount,
  reason: z.enum(X_CHECK_FAILURES).nullable(),
});

export type XCheckRunView = z.infer<typeof XCheckRunViewSchema>;

const XCheckViewSchema = z.object({
  scheduled: XCheckRunViewSchema,
  manual: XCheckRunViewSchema,
  storedPosts: WholeCount,
  needMicros: WholeCount,
  batchNeedMicros: WholeCount,
  spentTodayMicros: WholeCount,
});

export type XCheckView = z.infer<typeof XCheckViewSchema>;

export const XApiSettingsViewSchema = z.object({
  token: SealedCredentialStateSchema,
  itemLimitMicros: WholeCount,
  dayLimitMicros: WholeCount,
  checkLimitMicros: WholeCount,
  today: z.object({ micros: WholeCount }),
  check: XCheckViewSchema,
});

export type XApiSettingsView = z.infer<typeof XApiSettingsViewSchema>;

export const XApiLimitsConflictSchema = z.object({
  reason: z.literal("limits-changed"),
  settings: XApiSettingsViewSchema,
});

const X_API_VERIFY_REFUSALS = [...X_API_REFUSALS, "day-limit"] as const;

export type XApiVerifyRefusal = (typeof X_API_VERIFY_REFUSALS)[number];

const XApiRefusedSchema = z.object({
  kind: z.literal("refused"),
  reason: z.enum(X_API_REFUSALS),
  status: z.number().int().nullable(),
});

export type XApiRefused = z.infer<typeof XApiRefusedSchema>;

export const XApiVerifyResultSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("verified"), balanceUsd: z.number() }),
  XApiRefusedSchema.extend({ reason: z.enum(X_API_VERIFY_REFUSALS) }),
]);

export type XApiVerifyResult = z.infer<typeof XApiVerifyResultSchema>;

export const XApiSaveResponseSchema = z.union([XApiSettingsViewSchema, XApiRefusedSchema]);

export function refusedXApi<Reason extends XApiVerifyRefusal>(
  reason: Reason,
  status: number | null = null,
) {
  return { kind: "refused", reason, status } as const;
}

export interface XApiResources {
  readonly posts: number;
  readonly users: number;
  readonly media: number;
}

export function resourcesMicros({ posts, users, media }: XApiResources): number {
  return posts * X_API_POST_MICROS + users * X_API_USER_MICROS + media * X_API_MEDIA_MICROS;
}
