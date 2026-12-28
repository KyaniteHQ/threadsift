import { useEffect, useEffectEvent, useRef } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";

export function useEscapeDismissal(
  shown: () => boolean,
  dismiss: () => void,
  listening = true,
): void {
  const consuming = useRef(false);

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;

    if (shown()) {
      event.preventDefault();
      event.stopPropagation();
      consuming.current = true;
      dismiss();
    } else if (event.repeat && consuming.current) {
      event.preventDefault();
      event.stopPropagation();
    }
  });

  useEffect(() => {
    if (!listening) return NOTHING;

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
  }, [listening]);
}
