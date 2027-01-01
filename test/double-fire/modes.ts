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
