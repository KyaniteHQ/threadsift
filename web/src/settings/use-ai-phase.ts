import { useCallback, useEffect, useReducer, useRef } from "react";
import type { Dispatch } from "react";
import { flushSync } from "react-dom";

import type { Digest } from "../../../src/core/contract/digest-schema.ts";
import type { ConnectNotice } from "../../../src/core/contract/openrouter-contract.ts";
import { noticeAt } from "../base/address.ts";
import { useRoute } from "../base/navigate-context.ts";
import { useAfter, useGuard } from "../base/use-form.ts";
import type { LostAnswer } from "../kit/use-settings-action.ts";
import { AI_TEXT } from "./ai-text.ts";

export type Outcome =
  | { readonly kind: "ok"; readonly text: string; readonly digest?: Digest }
  | { readonly kind: "error"; readonly text: string };

type Phase = "idle" | "saving" | "verifying" | "waiting" | "connecting" | "leaving";

type Working = Exclude<Phase, "idle" | "leaving">;

export const LEAVING = "leaving";

const LEAVE_WAIT_MS = 2000;

const FAILED = {
  saving: AI_TEXT.saveFailed,
  verifying: AI_TEXT.verifyFailed,
  waiting: AI_TEXT.verifyFailed,
  connecting: AI_TEXT.connectFailed,
} as const satisfies Readonly<Record<Exclude<Working, "connecting">, LostAnswer>> &
  Readonly<Record<"connecting", string>>;

interface FormState {
  readonly phase: Phase;
  readonly outcome: Outcome | null;
  readonly notice: ConnectNotice | null;
}

type Event =
  | { readonly kind: "begin"; readonly phase: Working }
  | { readonly kind: "leave" }
  | { readonly kind: "settle"; readonly outcome: Outcome }
  | { readonly kind: "refuse"; readonly outcome: Outcome }
  | { readonly kind: "clear" }
  | { readonly kind: "return" }
  | { readonly kind: "notice"; readonly notice: ConnectNotice };

const START: FormState = { phase: "idle", outcome: null, notice: null };

function reduce(state: FormState, event: Event): FormState {
  if (event.kind === "begin") return { ...state, phase: event.phase, outcome: null };

  if (event.kind === "leave") return { ...state, phase: "leaving" };

  if (event.kind === "settle") return { phase: "idle", outcome: event.outcome, notice: null };

  if (event.kind === "refuse") {
    return state.phase === "idle" ? { ...state, outcome: event.outcome, notice: null } : state;
  }

  if (event.kind === "clear") {
    return state.phase === "idle" ? { ...state, outcome: null, notice: null } : state;
  }

  if (event.kind === "return") {
    return state.phase === LEAVING ? { ...state, phase: "idle" } : state;
  }

  if (event.kind === "notice") return { ...state, outcome: null, notice: event.notice };

  return event satisfies never;
}

export type Task = () => Promise<Outcome | typeof LEAVING>;

function useRefusals(dispatch: Dispatch<Event>) {
  const refuse = useCallback(
    (text: string) => {
      dispatch({ kind: "refuse", outcome: { kind: "error", text } });
    },
    [dispatch],
  );

  const clear = useCallback(() => {
    dispatch({ kind: "clear" });
  }, [dispatch]);

  return { refuse, clear };
}

function useLeaveExit(leaving: boolean, dispatch: Dispatch<Event>): () => void {
  const pending = useRef(false);

  const expire = useCallback(() => {
    pending.current = true;
    dispatch({ kind: "return" });
  }, [dispatch]);

  useAfter(leaving, LEAVE_WAIT_MS, expire);

  useEffect(() => {
    const onPageShow = (event: Readonly<PageTransitionEvent>): void => {
      if (!event.persisted) return;

      pending.current = false;
      dispatch({ kind: "return" });
    };

    window.addEventListener("pageshow", onPageShow);

    return () => {
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [dispatch]);

  return useCallback(() => {
    if (!pending.current) return;

    pending.current = false;
    window.stop();
  }, []);
}

export function useAiPhase() {
  const { address, visit, deliver } = useRoute();
  const [state, dispatch] = useReducer(reduce, START);
  const { phase, notice } = state;
  const { guard } = useGuard(phase === LEAVING);
  const arriving = noticeAt(address);

  useEffect(() => {
    if (arriving === null) return;

    dispatch({ kind: "notice", notice: arriving });
    deliver(visit);
  }, [arriving, deliver, visit]);

  const stayOnPage = useLeaveExit(phase === LEAVING, dispatch);

  const { refuse, clear } = useRefusals(dispatch);

  const run = useCallback(
    (next: Working, task: Task) => {
      guard(async () => {
        stayOnPage();
        dispatch({ kind: "begin", phase: next });

        try {
          const done = await task();

          if (done === LEAVING) {
            flushSync(() => {
              dispatch({ kind: "leave" });
            });
          } else dispatch({ kind: "settle", outcome: done });
        } catch {
          dispatch({ kind: "settle", outcome: { kind: "error", text: FAILED[next] } });
        }
      });
    },
    [guard, stayOnPage],
  );

  return { phase, outcome: state.outcome, notice, run, refuse, clear, stayOnPage };
}

export type AiPhase = ReturnType<typeof useAiPhase>;
