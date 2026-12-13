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
  | { readonly kind: "signed-in"; readonly check: Readonly<AbortController> }
  | { readonly kind: "adopt"; readonly database: string };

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
      return flow.kind === "settled" && hasLibrary(flow.view)
        ? { kind: "checking", check: event.check, view: flow.view }
        : flow;
    case "logged-out":
    case "signed-in":
      return { kind: "checking", check: event.check, view: LOADING };
    case "adopt":
      return flow.view.state === "signed-in" && flow.view.database !== event.database
        ? { ...flow, view: { ...flow.view, database: event.database } }
        : flow;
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
