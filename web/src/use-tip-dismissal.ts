import { useCallback, useEffect, useState } from "react";

export function useTipDismissal(): readonly [boolean, () => void] {
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const dismiss = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setDismissed(true);
    };

    document.addEventListener("keydown", dismiss, { capture: true });

    return () => {
      document.removeEventListener("keydown", dismiss, { capture: true });
    };
  }, []);

  const show = useCallback(() => {
    setDismissed(false);
  }, []);

  return [dismissed, show];
}
