import { useEffect, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

export const MODEL_CONTROLS = ["model", "modelChoice"] as const;

export const EFFORT_CONTROLS = ["effort"] as const;

export function checkedOrFirst(list: HTMLElement | null): HTMLInputElement | null {
  return (
    list?.querySelector<HTMLInputElement>("input:checked") ??
    list?.querySelector<HTMLInputElement>("input") ??
    null
  );
}

function useLastFocused() {
  const lastFocused = useRef<string | null>(null);

  useEffect(() => {
    const focused = () => {
      lastFocused.current = document.activeElement?.getAttribute("name") ?? null;
    };
    const leaving = ({
      target,
      relatedTarget,
    }: Readonly<{ target: unknown; relatedTarget: unknown }>) => {
      if (relatedTarget instanceof Element) {
        lastFocused.current = relatedTarget.getAttribute("name");
      } else {
        queueMicrotask(() => {
          if (target instanceof Element && target.isConnected) lastFocused.current = null;
        });
      }
    };

    document.addEventListener("focusin", focused, true);
    document.addEventListener("focusout", leaving, true);

    return () => {
      document.removeEventListener("focusin", focused, true);
      document.removeEventListener("focusout", leaving, true);
    };
  }, []);

  return lastFocused;
}

export function useFocusAcrossSwap(
  mode: string,
  names: ReadonlyArray<string>,
  {
    list,
    input,
  }: Readonly<{ list: RefObject<HTMLElement | null>; input: RefObject<HTMLElement | null> }>,
) {
  const lastFocused = useLastFocused();
  const shownMode = useRef(mode);

  useLayoutEffect(() => {
    const swapped = shownMode.current !== mode;

    shownMode.current = mode;

    if (!swapped || document.activeElement !== document.body) return;

    const last = lastFocused.current;

    if (last === null || !names.includes(last)) return;

    const shown = [checkedOrFirst(list.current), input.current].filter(
      (control) => control !== null,
    );
    const same = shown.find((control) => control.getAttribute("name") === last);

    (same ?? shown[0])?.focus();
  }, [mode, names, list, input, lastFocused]);
}
