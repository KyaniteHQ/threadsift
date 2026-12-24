type ConfirmFlow =
  | { readonly kind: "closed" }
  | { readonly kind: "asking" }
  | { readonly kind: "pending" }
  | { readonly kind: "failed" };

type ConfirmEvent =
  | { readonly kind: "ask" }
  | { readonly kind: "cancel" }
  | { readonly kind: "changed" }
  | { readonly kind: "confirm" }
  | { readonly kind: "refuse" }
  | { readonly kind: "done" };

export const CLOSED: ConfirmFlow = { kind: "closed" };

export function reduceConfirm(flow: ConfirmFlow, event: ConfirmEvent): ConfirmFlow {
  switch (event.kind) {
    case "changed":
      return flow.kind === "pending" ? { kind: "asking" } : flow;
    case "ask":
      return flow.kind === "closed" ? { kind: "asking" } : flow;
    case "cancel":
      return flow.kind === "asking" || flow.kind === "failed" ? CLOSED : flow;
    case "confirm":
      return flow.kind === "asking" || flow.kind === "failed" ? { kind: "pending" } : flow;
    case "refuse":
      return flow.kind === "pending" ? { kind: "failed" } : flow;
    case "done":
      return CLOSED;
    default: {
      const exhaustive: never = event;

      return exhaustive;
    }
  }
}
