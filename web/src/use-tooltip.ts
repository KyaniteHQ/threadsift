import { useCallback, useReducer, useRef } from "react";
import type { FocusEvent, PointerEvent } from "react";

import { useEscapeDismissal } from "./use-escape-dismissal.ts";

type Source = "hover" | "focus";

type TipState = Readonly<{ hover: boolean; focus: boolean; open: boolean }>;

type TipEvent =
  | Readonly<{ type: "enter" | "leave"; source: Source }>
  | Readonly<{ type: "dismiss" }>;

const IDLE: TipState = { hover: false, focus: false, open: false };

function reduce(state: TipState, event: TipEvent): TipState {
  if (event.type === "dismiss") return { ...state, open: false };

  if (event.type === "enter") return { ...state, [event.source]: true, open: true };

  const other = event.source === "hover" ? state.focus : state.hover;

  return { ...state, [event.source]: false, open: state.open && other };
}

function drawn(control: Element): boolean {
  const tip = getComputedStyle(control, "::after");

  return control.isConnected && tip.content !== "none" && tip.display !== "none";
}

export type Tip = Readonly<{
  "data-tip": string;
  "data-tip-on": true | undefined;
  onPointerEnter: (event: Readonly<Pick<PointerEvent<HTMLElement>, "currentTarget">>) => void;
  onPointerLeave: () => void;
  onFocus: (event: Readonly<Pick<FocusEvent<HTMLElement>, "target" | "currentTarget">>) => void;
  onBlur: () => void;
  onClickCapture: () => void;
}>;

export function useTooltip(label: string): Tip {
  const [state, dispatch] = useReducer(reduce, IDLE);
  const control = useRef<Element | null>(null);

  const dismiss = useCallback(() => {
    dispatch({ type: "dismiss" });
  }, []);

  useEscapeDismissal(
    () => state.open && control.current !== null && drawn(control.current),
    dismiss,
    state !== IDLE,
  );

  return {
    "data-tip": label,
    "data-tip-on": state.open ? true : undefined,
    onPointerEnter: (event) => {
      control.current = event.currentTarget;
      dispatch({ type: "enter", source: "hover" });
    },
    onPointerLeave: () => {
      dispatch({ type: "leave", source: "hover" });
    },
    onFocus: (event) => {
      if (event.target instanceof Element && event.target.matches(":focus-visible")) {
        control.current = event.currentTarget;
        dispatch({ type: "enter", source: "focus" });
      }
    },
    onBlur: () => {
      dispatch({ type: "leave", source: "focus" });
    },
    onClickCapture: dismiss,
  };
}
