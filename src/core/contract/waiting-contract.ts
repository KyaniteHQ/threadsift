import { z } from "zod";

import { PROVIDER_FAILURES } from "./digest-failure.ts";
import { HttpUrlSchema } from "./item-wire.ts";
import { LibraryNoticeSchema } from "./notice-contract.ts";
import { X_READER_FAILURES } from "./x-read-note.ts";

export const TRIED_AGAIN = ["unopened", "unreached"] as const;

export const WAITING_STATES = [...TRIED_AGAIN, "no-host", "not-found", "refused"] as const;

export type WaitingState = (typeof WAITING_STATES)[number];

export const UNSAVED_CODES = ["gone", "waiting"] as const;

export const BATCH_CODES = [...UNSAVED_CODES, "unopened"] as const;

export type BatchCode = (typeof BATCH_CODES)[number];

export type UnsavedCode = (typeof UNSAVED_CODES)[number];

export function isTriedAgain(state: WaitingState): state is (typeof TRIED_AGAIN)[number] {
  return TRIED_AGAIN.some((again) => again === state);
}

export function unsavedCodeOf(state: WaitingState): UnsavedCode {
  return isTriedAgain(state) ? "waiting" : "gone";
}

export const WaitingLinkSchema = z.object({
  url: HttpUrlSchema,
  state: z.enum(WAITING_STATES),
  lastTriedAt: z.number().int().nullable(),
  nextTryAt: z.number().int().nullable(),
  claim: z.string().nullable(),
});

export type WaitingLink = Readonly<z.infer<typeof WaitingLinkSchema>>;

const waiting = z.number().int().positive();

export const ServiceTroubleSchema = z.discriminatedUnion("service", [
  z.object({
    service: z.literal("grok-bot"),
    cause: z.enum(X_READER_FAILURES["grok-bot"]),
    waiting,
  }),
  z.object({ service: z.literal("x-api"), cause: z.enum(X_READER_FAILURES["x-api"]), waiting }),
  z.object({ service: z.literal("provider"), cause: z.enum(PROVIDER_FAILURES), waiting }),
  z.object({ service: z.literal("x-credit"), days: z.number().int().nonnegative() }),
]);

export type ServiceTrouble = Readonly<z.infer<typeof ServiceTroubleSchema>>;

export const WaitingPageSchema = z.object({
  links: z.array(WaitingLinkSchema).readonly(),
  next: z.string().nullable(),
});

export type WaitingPage = Readonly<z.infer<typeof WaitingPageSchema>>;

const WaitingHeadSchema = z.object({
  total: z.number().int().nonnegative(),
  triesAgain: z.boolean(),
  services: z.array(ServiceTroubleSchema).readonly(),
  notices: z.array(LibraryNoticeSchema).readonly(),
});

export type WaitingHead = Readonly<z.infer<typeof WaitingHeadSchema>>;

export const WaitingLinksSchema = WaitingPageSchema.extend(WaitingHeadSchema.shape);

export type WaitingLinks = Readonly<z.infer<typeof WaitingLinksSchema>>;

export const WaitingReadSchema = WaitingPageSchema.extend(WaitingHeadSchema.partial().shape);
