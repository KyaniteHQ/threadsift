import { useCallback, useState } from "react";
import type { FocusEvent, KeyboardEvent } from "react";

type Leaving = Readonly<Pick<FocusEvent, "currentTarget" | "relatedTarget">>;

export function usePressed() {
  const [pressed, setPressed] = useState(false);

  const press = useCallback(() => {
    setPressed(true);
  }, []);

  const tabbed = useCallback(
    ({ key }: Readonly<Pick<KeyboardEvent, "key">>) => {
      if (key === "Tab") press();
    },
    [press],
  );

  const leave = useCallback(({ currentTarget, relatedTarget }: Leaving) => {
    if (!currentTarget.contains(relatedTarget)) setPressed(false);
  }, []);

  return { pressed, press, tabbed, leave };
}
