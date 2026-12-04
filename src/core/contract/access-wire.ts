import { z } from "zod";

import { SETUP_CODE_STATUSES } from "./access-contract.ts";
import {
  DEFAULT_SCOPES,
  DailyBudgetSchema,
  ScopeListSchema,
  TokenBudgetSchema,
} from "./agent-token-contract.ts";

const LibrarySessionSchema = z.object({ database: z.string().min(1), libraryEmpty: z.boolean() });

export const SessionStateSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("setup"), code: z.enum(SETUP_CODE_STATUSES) }),
  LibrarySessionSchema.extend({ state: z.literal("demo") }),
  z.object({ state: z.literal("signed-out") }),
  LibrarySessionSchema.extend({ state: z.literal("signed-in") }),
]);

export const SetupCodeRequestSchema = z.object({ code: z.string() });

export const SetupRequestSchema = z.object({ code: z.string(), password: z.string() });

export const LoginRequestSchema = z.object({ password: z.string() });

export const ChangePasswordRequestSchema = z.object({
  current: z.string(),
  password: z.string(),
});

export const ResetPasswordRequestSchema = z.object({
  code: z.string(),
  password: z.string(),
  revokeTokens: z
    .boolean()
    .optional()
    .describe(
      "Revoke every agent token in the same write as a successful password reset. Defaults to false.",
    ),
});

export const TOKEN_NAME_MAX = 80;

const TokenNameSchema = z.string().trim().min(1).max(TOKEN_NAME_MAX);

export const CreateTokenRequestSchema = z.object({
  name: TokenNameSchema,
  scopes: ScopeListSchema.min(1)
    .readonly()
    .default([...DEFAULT_SCOPES]),
  dailyBudget: DailyBudgetSchema.optional(),
});

export const RevokeTokensRequestSchema = z.object({
  ids: z.array(z.int().positive()).min(1).readonly(),
});
export type RevokeTokensRequest = z.infer<typeof RevokeTokensRequestSchema>;

export const ChangeBudgetRequestSchema = z.object({ dailyBudget: DailyBudgetSchema });

const TokenSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  createdAt: z.number().int(),
  lastUsedAt: z.number().int().nullable(),
  scopes: ScopeListSchema.readonly(),
  budget: TokenBudgetSchema,
});

export const CreatedTokenResponseSchema = z.object({ token: TokenSchema, value: z.string() });

export const TokenSummaryResponseSchema = z.object({ token: TokenSchema });

export const TokenListResponseSchema = z.object({ tokens: z.array(TokenSchema) });

export const CallerScopesResponseSchema = z.object({ scopes: ScopeListSchema.readonly() });

export type Token = z.infer<typeof TokenSchema>;

export type CreateTokenRequest = z.input<typeof CreateTokenRequestSchema>;

export type ChangeBudgetRequest = z.infer<typeof ChangeBudgetRequestSchema>;
