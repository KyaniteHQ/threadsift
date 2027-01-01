import type { Session } from "./access-api.ts";
import type { Observation } from "./entered-library.ts";

export type View = Session | { readonly state: "loading" } | { readonly state: "unreachable" };

interface Library {
  readonly mount: number;
  readonly enteredAt: number;
  readonly signIn: number;
  readonly signInLost: boolean;
}

type ObservedTimes = Readonly<Pick<Observation, "startedAt" | "arrivedAt">>;

export type SessionFlow = Library &
  (
    | { readonly kind: "settled"; readonly view: View }
    | {
        readonly kind: "checking";
        readonly check: Readonly<AbortController>;
        readonly afterSignIn: boolean;
        readonly view: View;
      }
  );

export type SessionEvent =
  | { readonly kind: "check"; readonly check: Readonly<AbortController> }
  | (ObservedTimes & {
      readonly kind: "answer";
      readonly check: Readonly<AbortController>;
      readonly view: View;
    })
  | { readonly kind: "unauthorized"; readonly check: Readonly<AbortController> }
  | { readonly kind: "logged-out"; readonly check: Readonly<AbortController> }
  | { readonly kind: "signed-in"; readonly check: Readonly<AbortController> }
  | (Observation & { readonly kind: "adopt" });

const LOADING: View = { state: "loading" };
export const UNREACHABLE: View = { state: "unreachable" };

export function hasLibrary(view: View): view is Extract<Session, { database: string }> {
  return view.state === "signed-in" || view.state === "demo";
}

export function libraryOf(view: View): string | null {
  return hasLibrary(view) ? view.database : null;
}

function dropped(
  flow: SessionFlow,
  library: string | null,
  { startedAt, arrivedAt }: ObservedTimes,
): boolean {
  const shown = libraryOf(flow.view);

  return (
    library !== null &&
    shown !== null &&
    library !== shown &&
    startedAt <= flow.enteredAt &&
    flow.enteredAt <= arrivedAt
  );
}

function settled(
  flow: Extract<SessionFlow, { kind: "checking" }>,
  { view: answered, startedAt, arrivedAt }: Readonly<Extract<SessionEvent, { kind: "answer" }>>,
): SessionFlow {
  const before = libraryOf(flow.view);
  const after = libraryOf(answered);
  const kept =
    dropped(flow, after, { startedAt, arrivedAt }) ||
    (hasLibrary(flow.view) && answered.state === "unreachable");
  const view = kept ? flow.view : answered;
  const moved = libraryOf(view) !== before;

  return {
    kind: "settled",
    view,
    mount: moved ? flow.mount + 1 : flow.mount,
    signIn: flow.signIn,
    signInLost: view.state === "signed-out" && (flow.afterSignIn || flow.signInLost),
    enteredAt: moved ? arrivedAt : flow.enteredAt,
  };
}

function adopted(
  flow: SessionFlow,
  { database, startedAt, arrivedAt }: Readonly<Extract<SessionEvent, { kind: "adopt" }>>,
): SessionFlow {
  return flow.view.state === "signed-in" &&
    flow.view.database !== database &&
    !dropped(flow, database, { startedAt, arrivedAt })
    ? { ...flow, view: { ...flow.view, database }, enteredAt: arrivedAt }
    : flow;
}

export function startSession(): SessionFlow {
  return { kind: "settled", view: LOADING, mount: 0, enteredAt: 0, signIn: 0, signInLost: false };
}

export function reduceSession(flow: SessionFlow, event: SessionEvent): SessionFlow {
  switch (event.kind) {
    case "check":
      return { ...flow, kind: "checking", check: event.check, afterSignIn: false };
    case "unauthorized":
      return flow.kind === "settled" && hasLibrary(flow.view)
        ? { ...flow, kind: "checking", check: event.check, afterSignIn: false }
        : flow;
    case "logged-out":
    case "signed-in":
      return {
        ...flow,
        kind: "checking",
        check: event.check,
        afterSignIn: event.kind === "signed-in",
        view: LOADING,
        enteredAt: 0,
        signInLost: false,
        signIn: event.kind === "signed-in" ? flow.signIn + 1 : flow.signIn,
      };
    case "adopt":
      return adopted(flow, event);
    case "answer":
      return flow.kind === "checking" && flow.check === event.check ? settled(flow, event) : flow;
    default:
      return event satisfies never;
  }
}
