import { useCallback, useState } from "react";

export function useOffChoice(off: boolean, press: () => void) {
  const [focused, setFocused] = useState(false);

  const follow = useCallback(({ currentTarget }: Readonly<{ currentTarget: EventTarget }>) => {
    setFocused(document.activeElement === currentTarget);
  }, []);

  return {
    disabled: off && !focused,
    "aria-disabled": off && focused ? true : undefined,
    onClick: off ? undefined : press,
    onFocus: follow,
    onBlur: follow,
  } as const;
}
