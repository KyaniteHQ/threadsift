import type { Context } from "hono";

export const UNSUPPORTED_TASK = "unsupported-task";

export const TASK_CLOSED = "The task no longer takes an answer";

type AnswerOutcome =
  | { readonly kind: "accepted" }
  | { readonly kind: "unsupported" }
  | { readonly kind: "closed" }
  | { readonly kind: "invalid"; readonly reasons: string };

export function answered(c: Context, outcome: AnswerOutcome) {
  switch (outcome.kind) {
    case "accepted":
      return c.body(null, 204);
    case "unsupported":
      return c.json({ error: UNSUPPORTED_TASK }, 400);
    case "invalid":
      return c.json({ error: outcome.reasons }, 400);
    case "closed":
      return c.json({ error: TASK_CLOSED }, 409);
    default: {
      const exhaustive: never = outcome;

      return exhaustive;
    }
  }
}
