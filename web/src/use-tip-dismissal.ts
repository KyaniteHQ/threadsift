import { useCallback, useEffect, useRef, useState } from "react";

export function useTipDismissal(showing?: () => boolean): readonly [boolean, () => void] {
  const [dismissed, setDismissed] = useState(false);
  const hidden = useRef(false);

  useEffect(() => {
    const dismiss = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;

      if (!hidden.current && showing?.() === true) event.preventDefault();

      hidden.current = true;
      setDismissed(true);
    };

    document.addEventListener("keydown", dismiss, { capture: true });

    return () => {
      document.removeEventListener("keydown", dismiss, { capture: true });
    };
  }, [showing]);

  const show = useCallback(() => {
    hidden.current = false;
    setDismissed(false);
  }, []);

  return [dismissed, show];
}
