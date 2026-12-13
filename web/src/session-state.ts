import type { Session } from "./access-api.ts";

export type View = Session | { readonly state: "loading" } | { readonly state: "unreachable" };

interface Library {
  readonly mount: number;
  readonly observedAt: number;
}

type SessionFlow = Library &
  (
    | { readonly kind: "settled"; readonly view: View }
    | { readonly kind: "checking"; readonly check: Readonly<AbortController>; readonly view: View }
  );

export type SessionEvent =
  | { readonly kind: "check"; readonly check: Readonly<AbortController> }
  | {
      readonly kind: "answer";
      readonly check: Readonly<AbortController>;
      readonly view: View;
      readonly askedAt: number;
    }
  | { readonly kind: "unauthorized"; readonly check: Readonly<AbortController> }
  | { readonly kind: "logged-out"; readonly check: Readonly<AbortController> }
  | { readonly kind: "signed-in"; readonly check: Readonly<AbortController> }
  | { readonly kind: "adopt"; readonly database: string; readonly askedAt: number };

const LOADING: View = { state: "loading" };
export const UNREACHABLE: View = { state: "unreachable" };

export function hasLibrary(view: View): view is Extract<Session, { database: string }> {
  return view.state === "signed-in" || view.state === "demo";
}

function libraryOf(view: View): string | null {
  return hasLibrary(view) ? view.database : null;
}

function answeredView(shown: View, answered: View, superseded: boolean): View {
  return hasLibrary(shown) && (answered.state === "unreachable" || superseded) ? shown : answered;
}

function settled(flow: SessionFlow, answered: View, askedAt: number): SessionFlow {
  const before = libraryOf(flow.view);
  const after = libraryOf(answered);
  const superseded =
    before !== null && after !== null && after !== before && askedAt < flow.observedAt;
  const view = answeredView(flow.view, answered, superseded);
  const moved = libraryOf(view) !== before;
  const observed = view === answered ? Math.max(askedAt, moved ? 0 : flow.observedAt) : null;

  return {
    kind: "settled",
    view,
    mount: moved ? flow.mount + 1 : flow.mount,
    observedAt: observed ?? flow.observedAt,
  };
}

function adopted(flow: SessionFlow, database: string, askedAt: number): SessionFlow {
  return flow.view.state === "signed-in" &&
    flow.view.database !== database &&
    askedAt > flow.observedAt
    ? { ...flow, view: { ...flow.view, database }, observedAt: askedAt }
    : flow;
}

export function startSession(): SessionFlow {
  return { kind: "settled", view: LOADING, mount: 0, observedAt: 0 };
}

export function reduceSession(flow: SessionFlow, event: SessionEvent): SessionFlow {
  switch (event.kind) {
    case "check":
      return { ...flow, kind: "checking", check: event.check };
    case "unauthorized":
      return flow.kind === "settled" && hasLibrary(flow.view)
        ? { ...flow, kind: "checking", check: event.check }
        : flow;
    case "logged-out":
    case "signed-in":
      return { ...flow, kind: "checking", check: event.check, view: LOADING, observedAt: 0 };
    case "adopt":
      return adopted(flow, event.database, event.askedAt);
    case "answer":
      return flow.kind === "checking" && flow.check === event.check
        ? settled(flow, event.view, event.askedAt)
        : flow;
    default: {
      const exhaustive: never = event;

      return exhaustive;
    }
  }
}
