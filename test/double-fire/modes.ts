import { z } from "zod";

import type { FaultHow } from "./stage.ts";

export type Mode =
  | { readonly kind: "none" | "once" | "again" | "late" | "other-only" }
  | { readonly kind: "twice" | "storm" | "other"; readonly seed: number }
  | { readonly kind: "overlap"; readonly at: number; readonly seed: number }
  | { readonly kind: "fault"; readonly how: FaultHow; readonly at: number }
  | { readonly kind: "crash" | "between" | "overtaken"; readonly at: number }
  | {
      readonly kind: "in-order";
      readonly first: "fire" | "other";
      readonly gap: "now" | "an-hour";
    };

export const modeName = (mode: Mode): string => Object.values(mode).join(" ");

const place = z.coerce.number().int().positive();

const Words: z.ZodType<Mode> = z.union([
  z
    .tuple([z.enum(["none", "once", "again", "late", "other-only"])])
    .transform(([kind]) => ({ kind })),
  z
    .tuple([z.enum(["twice", "storm", "other"]), z.coerce.number().int()])
    .transform(([kind, seed]) => ({ kind, seed })),
  z
    .tuple([z.literal("overlap"), place, z.coerce.number().int()])
    .transform(([kind, at, seed]) => ({ kind, at, seed })),
  z
    .tuple([z.literal("fault"), z.enum(["die-before", "die-after", "lose-answer", "stall"]), place])
    .transform(([kind, how, at]) => ({ kind, how, at })),
  z
    .tuple([z.enum(["crash", "between", "overtaken"]), place])
    .transform(([kind, at]) => ({ kind, at })),
  z
    .tuple([z.literal("in-order"), z.enum(["fire", "other"]), z.enum(["now", "an-hour"])])
    .transform(([kind, first, gap]) => ({ kind, first, gap })),
]);

export const modeNamed = (name: string): Mode => Words.parse(name.split(" "));
