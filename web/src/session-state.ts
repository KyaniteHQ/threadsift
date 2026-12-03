import type { Session } from "./access-api.ts";

export type View = Session | { readonly state: "loading" } | { readonly state: "unreachable" };

type SessionFlow =
  | { readonly kind: "settled"; readonly view: View }
  | { readonly kind: "checking"; readonly check: Readonly<AbortController>; readonly view: View };

export type SessionEvent =
  | { readonly kind: "check"; readonly check: Readonly<AbortController> }
  | { readonly kind: "answer"; readonly check: Readonly<AbortController>; readonly view: View }
  | { readonly kind: "unauthorized"; readonly check: Readonly<AbortController> }
  | { readonly kind: "logged-out"; readonly check: Readonly<AbortController> }
  | { readonly kind: "signed-in"; readonly check: Readonly<AbortController> };

const LOADING: View = { state: "loading" };
export const UNREACHABLE: View = { state: "unreachable" };

export function hasLibrary(view: View): view is Extract<Session, { database: string }> {
  return view.state === "signed-in" || view.state === "demo";
}

function answeredView(shown: View, answered: View): View {
  return hasLibrary(shown) && answered.state === "unreachable" ? shown : answered;
}

export function startSession(): SessionFlow {
  return { kind: "settled", view: LOADING };
}

export function reduceSession(flow: SessionFlow, event: SessionEvent): SessionFlow {
  switch (event.kind) {
    case "check":
      return { kind: "checking", check: event.check, view: flow.view };
    case "unauthorized":
      return flow.kind === "settled" && flow.view.state === "signed-in"
        ? { kind: "checking", check: event.check, view: flow.view }
        : flow;
    case "logged-out":
    case "signed-in":
      return { kind: "checking", check: event.check, view: LOADING };
    case "answer":
      return flow.kind === "checking" && flow.check === event.check
        ? { kind: "settled", view: answeredView(flow.view, event.view) }
        : flow;
    default: {
      const exhaustive: never = event;

      return exhaustive;
    }
  }
}
