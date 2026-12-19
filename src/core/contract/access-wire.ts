import { z } from "zod";

import {
  CONFIG_HOMES,
  OWNER_KEY_PATTERN,
  RESET_WAYS,
  SETUP_CODE_STATUSES,
} from "./access-contract.ts";
import {
  DEFAULT_SCOPES,
  DailyBudgetSchema,
  ScopeListSchema,
  TokenBudgetSchema,
  TokenScopesSchema,
} from "./agent-token-contract.ts";

const LibrarySessionSchema = z.object({ database: z.string().min(1), noItems: z.boolean() });

export const SessionStateSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("setup"), code: z.enum(SETUP_CODE_STATUSES) }),
  LibrarySessionSchema.extend({ state: z.literal("demo") }),
  z.object({
    state: z.literal("signed-out"),
    needsOwnerKey: z.boolean(),
    resetWay: z.enum(RESET_WAYS),
  }),
  LibrarySessionSchema.extend({
    state: z.literal("signed-in"),
    spentResetCodeIn: z.enum(CONFIG_HOMES).nullable(),
  }),
]);

export const SetupCodeRequestSchema = z.object({ code: z.string() });

export const LoginRequestSchema = z.object({ key: z.string() });

export const ChangeOwnerKeyRequestSchema = z.object({ currentKey: z.string() });

export const ResetOwnerKeyRequestSchema = z.object({
  code: z.string(),
  revokeTokens: z
    .boolean()
    .optional()
    .describe(
      "Revoke every agent token in the same write as a successful reset. Defaults to false.",
    ),
});

const LeftMsSchema = z.number().int().nonnegative();

export const ResetCodeWrittenResponseSchema = z.union([
  z.object({
    written: z.boolean(),
    issuedAt: z.number().int(),
    nextAt: z.number().int(),
    useWithinMs: LeftMsSchema,
  }),
  z.object({
    written: z.literal(false),
    issuedAt: z.null(),
    nextAt: z.number().int(),
    useWithinMs: z.null(),
  }),
]);

export const OwnerKeyResponseSchema = z.object({ ownerKey: z.string().regex(OWNER_KEY_PATTERN) });

export const ResetKeyResponseSchema = z.union([
  OwnerKeyResponseSchema.extend({ activateWithinMs: LeftMsSchema }),
  z.strictObject(OwnerKeyResponseSchema.shape),
]);

export const ActivateOwnerKeyRequestSchema = z.object({
  key: z.string().regex(OWNER_KEY_PATTERN),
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

const TokenFields = {
  id: z.number().int(),
  name: z.string(),
  createdAt: z.number().int(),
  lastUsedAt: z.number().int().nullable(),
  budget: TokenBudgetSchema,
  botInstall: z.boolean(),
};

const TokenSchema = z.object({ ...TokenFields, scopes: TokenScopesSchema });

const CreatedTokenSchema = z.object({ ...TokenFields, scopes: ScopeListSchema.readonly() });

export const CreatedTokenResponseSchema = z.object({
  token: CreatedTokenSchema,
  value: z.string(),
});

export const TokenSummaryResponseSchema = z.object({ token: TokenSchema });

export const TokenListResponseSchema = z.object({ tokens: z.array(TokenSchema) });

export const CallerScopesResponseSchema = z.object({ scopes: ScopeListSchema.readonly() });

export type Token = z.infer<typeof TokenSchema>;

export type CreatedToken = z.infer<typeof CreatedTokenSchema>;

export type CreateTokenRequest = z.input<typeof CreateTokenRequestSchema>;

export type ChangeBudgetRequest = z.infer<typeof ChangeBudgetRequestSchema>;
