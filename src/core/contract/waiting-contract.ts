import { z } from "zod";

import { HttpUrlSchema } from "./item-wire.ts";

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
});

export type WaitingLink = Readonly<z.infer<typeof WaitingLinkSchema>>;

export const WaitingLinksSchema = z.object({ links: z.array(WaitingLinkSchema).readonly() });
