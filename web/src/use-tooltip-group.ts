import { type FocusEvent, useCallback, useEffect, useEffectEvent, useReducer, useRef } from "react";

type Source = "hover" | "focus";

type TipState = Readonly<{ hover: string | null; focus: string | null; active: string | null }>;

type TipEvent =
  | Readonly<{ type: "enter" | "leave"; source: Source; id: string }>
  | Readonly<{ type: "dismiss" }>;

const IDLE: TipState = { hover: null, focus: null, active: null };

function reduce(state: TipState, event: TipEvent): TipState {
  if (event.type === "dismiss") return { ...state, active: null };

  if (event.type === "enter") return { ...state, [event.source]: event.id, active: event.id };

  if (state[event.source] !== event.id) return state;

  const other = event.source === "hover" ? state.focus : state.hover;
  const left = { ...state, [event.source]: null };

  return state.active === event.id ? { ...left, active: other } : left;
}

function useEscapeDismissal(shown: boolean, dismiss: () => void): void {
  const consuming = useRef(false);

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape") return;

    if (shown) {
      event.preventDefault();
      consuming.current = true;
      dismiss();
    } else if (event.repeat && consuming.current) {
      event.preventDefault();
    }
  });

  useEffect(() => {
    const press = (event: KeyboardEvent): void => {
      onKeyDown(event);
    };
    const release = (event: KeyboardEvent): void => {
      if (event.key === "Escape") consuming.current = false;
    };

    document.addEventListener("keydown", press, { capture: true });
    document.addEventListener("keyup", release, { capture: true });

    return () => {
      document.removeEventListener("keydown", press, { capture: true });
      document.removeEventListener("keyup", release, { capture: true });
    };
  }, []);
}

export type Tip = Readonly<{
  "data-tip": string;
  "data-tip-on": true | undefined;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  onFocus: (event: Readonly<Pick<FocusEvent, "target">>) => void;
  onBlur: () => void;
}>;

export type ActionTip = Tip & Readonly<{ onClickCapture: () => void }>;

export type TooltipGroup = Readonly<{
  tipFor: (id: string, label: string) => Tip;
  actionTipFor: (id: string, label: string) => ActionTip;
}>;

export function useTooltipGroup(): TooltipGroup {
  const [state, dispatch] = useReducer(reduce, IDLE);

  const dismiss = useCallback(() => {
    dispatch({ type: "dismiss" });
  }, []);

  useEscapeDismissal(state.active !== null, dismiss);

  const tipFor = (id: string, label: string): Tip => ({
    "data-tip": label,
    "data-tip-on": state.active === id ? true : undefined,
    onPointerEnter: () => {
      dispatch({ type: "enter", source: "hover", id });
    },
    onPointerLeave: () => {
      dispatch({ type: "leave", source: "hover", id });
    },
    onFocus: (event) => {
      if (event.target instanceof Element && event.target.matches(":focus-visible")) {
        dispatch({ type: "enter", source: "focus", id });
      }
    },
    onBlur: () => {
      dispatch({ type: "leave", source: "focus", id });
    },
  });

  const actionTipFor = (id: string, label: string): ActionTip => ({
    ...tipFor(id, label),
    onClickCapture: dismiss,
  });

  return { tipFor, actionTipFor };
}
