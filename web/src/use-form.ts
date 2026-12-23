import { useCallback, useEffect, useContext, useLayoutEffect, useRef, useState } from "react";
import type { ChangeEvent, RefObject, SubmitEvent } from "react";

import { FieldVoiceContext } from "./field-voice-context.ts";
import { useSettingShown } from "./setting-context.ts";

export interface FieldState {
  readonly value: string;
  readonly error: string | null;
  readonly ref: RefObject<HTMLInputElement | null>;
  readonly change: (event: ChangeEvent<HTMLInputElement>) => void;
  readonly describeError: boolean;
  readonly left: () => void;
  readonly fail: (message: string | null, focus?: boolean, otherError?: string | null) => void;
  readonly clear: () => void;
  readonly set: (value: string) => void;
}

type Failure = Readonly<{ message: string | null; focus: boolean; otherError: string }>;

function useFailureFocus(ref: RefObject<HTMLInputElement | null>, failure: Failure) {
  const announce = useContext(FieldVoiceContext)?.announce;
  useLayoutEffect(() => {
    const field = ref.current;
    if (!field || failure.message === null || !failure.focus) return;
    const alreadyFocused = document.activeElement === field;
    if (!alreadyFocused) field.focus();
    const spoken = [
      alreadyFocused || failure.otherError !== "" ? failure.message : "",
      failure.otherError,
    ]
      .filter(Boolean)
      .join(" ");
    if (spoken) announce?.(spoken, true);
  }, [announce, failure, ref]);
}

export function useField(initialValue = ""): FieldState {
  const ref = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initialValue);
  const [describeError, setDescribeError] = useState(true);
  const left = useCallback(() => {
    setDescribeError(true);
  }, []);
  const [failure, setFailure] = useState<Failure>({ message: null, focus: false, otherError: "" });
  useFailureFocus(ref, failure);

  const change = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    setValue(event.target.value);
  }, []);

  const fail = useCallback(
    (message: string | null, focus = true, otherError: string | null = null) => {
      setDescribeError(
        message === null || (otherError === null && document.activeElement !== ref.current),
      );
      setFailure({ message, focus, otherError: otherError ?? "" });
    },
    [],
  );

  const clear = useCallback(() => {
    setValue("");
  }, []);

  return {
    value,
    error: failure.message,
    describeError,
    left,
    ref,
    change,
    fail,
    clear,
    set: setValue,
  };
}

export function useFocusOnMount(ref: RefObject<HTMLElement | null>, enabled = true): void {
  useEffect(() => {
    if (enabled) {
      ref.current?.focus();
    }
  }, [enabled, ref]);
}

export function useAfter(armed: boolean | number, ms: number, run: () => void): void {
  useEffect(() => {
    const timer = armed === false || armed === 0 ? 0 : window.setTimeout(run, ms);

    return () => {
      window.clearTimeout(timer);
    };
  }, [armed, ms, run]);
}

export function useEscape(
  onEscape: () => void,
  within?: RefObject<HTMLElement | null>,
  active = true,
): void {
  const shown = useSettingShown();

  useEffect(() => {
    const target = within === undefined ? document.documentElement : within.current;

    const onKeyDown = ({
      key,
      defaultPrevented,
    }: Readonly<Pick<KeyboardEvent, "key" | "defaultPrevented">>): void => {
      if (active && shown && key === "Escape" && !defaultPrevented) {
        onEscape();
      }
    };

    target?.addEventListener("keydown", onKeyDown);

    return () => {
      target?.removeEventListener("keydown", onKeyDown);
    };
  }, [active, onEscape, shown, within]);
}

export function useGuard(blocked = false) {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  const guard = useCallback(
    (task: () => Promise<void>) => {
      if (running.current || blocked) {
        return;
      }

      running.current = true;
      setBusy(true);
      void task().finally(() => {
        running.current = false;
        setBusy(false);
      });
    },
    [blocked],
  );

  return { busy, guard };
}

export function useSubmit(run: () => Promise<void>, blocked = false) {
  const { busy, guard } = useGuard(blocked);

  const onSubmit = useCallback(
    (event: SubmitEvent<HTMLFormElement>) => {
      event.preventDefault();
      guard(run);
    },
    [guard, run],
  );

  return { busy, onSubmit };
}
