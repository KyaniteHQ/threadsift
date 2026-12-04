import { addTransitionType, startTransition, useCallback, useState } from "react";

export const SCREEN_TRANSITION = "navigation";

export function useScreenState<Value>(initial: Value | (() => Value)) {
  const [value, setValue] = useState(initial);

  const show = useCallback((next: Value) => {
    startTransition(() => {
      addTransitionType(SCREEN_TRANSITION);
      setValue(next);
    });
  }, []);

  return [value, show] as const;
}
