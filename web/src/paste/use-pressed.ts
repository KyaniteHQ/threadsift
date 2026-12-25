import { useCallback, useState } from "react";
import type { FocusEvent } from "react";

type Leaving = Readonly<Pick<FocusEvent, "currentTarget" | "relatedTarget">>;

export function usePressed() {
  const [pressed, setPressed] = useState(false);

  const press = useCallback(() => {
    setPressed(true);
  }, []);

  const leave = useCallback(({ currentTarget, relatedTarget }: Leaving) => {
    if (!currentTarget.contains(relatedTarget)) setPressed(false);
  }, []);

  return { pressed, press, leave };
}
