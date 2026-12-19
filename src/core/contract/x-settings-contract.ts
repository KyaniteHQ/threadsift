import { z } from "zod";

import { GROK_BOT_UNREADY } from "./grok-bot-contract.ts";
import { SealedCredentialStateSchema } from "./sealed-credential.ts";
import { X_READER_API } from "./x-api-contract.ts";

export const X_READER_BOT = "grok-bot";

export const X_READER_CHOICES = ["auto", X_READER_BOT, X_READER_API] as const;

export type XReaderChoice = (typeof X_READER_CHOICES)[number];

export const X_BOT_STATES = ["ready", ...GROK_BOT_UNREADY] as const;

export const AUTO_REASONS = ["bot-ready", "api-token-saved", "no-reader"] as const;

export type AutoReason = (typeof AUTO_REASONS)[number];

export const XSettingsViewSchema = z.object({
  reader: z.enum(X_READER_CHOICES),
  bot: z.enum(X_BOT_STATES),
  api: SealedCredentialStateSchema,
  auto: z.object({
    reader: z.enum([X_READER_BOT, X_READER_API]).nullable(),
    because: z.enum(AUTO_REASONS),
  }),
});

export const XReaderInputSchema = z.object({ reader: z.enum(X_READER_CHOICES) });

export type XBotState = (typeof X_BOT_STATES)[number];

export type XSettingsView = z.output<typeof XSettingsViewSchema>;
