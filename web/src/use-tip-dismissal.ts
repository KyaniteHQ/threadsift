import { useCallback, useEffect, useState } from "react";

export function useTipDismissal(): readonly [boolean, () => void] {
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const dismiss = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setDismissed(true);
    };

    document.addEventListener("keydown", dismiss);

    return () => {
      document.removeEventListener("keydown", dismiss);
    };
  }, []);

  const show = useCallback(() => {
    setDismissed(false);
  }, []);

  return [dismissed, show];
}
