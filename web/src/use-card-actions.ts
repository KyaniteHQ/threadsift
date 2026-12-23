import { useCallback } from "react";

import type { SaveTarget } from "./api.ts";
import type { Shown } from "./paste-card.ts";
import type { useGuard } from "./use-form.ts";

export function useCardRetry(
  shown: Shown | null,
  guard: ReturnType<typeof useGuard>["guard"],
  saveValue: (target: SaveTarget, origin: "card") => Promise<void>,
) {
  return useCallback(() => {
    if (shown !== null) {
      const target = shown.kind === "notice" ? shown.retry : null;

      guard(() => saveValue(target ?? { kind: "paste", url: shown.url }, "card"));
    }
  }, [guard, saveValue, shown]);
}

export function useOpenShown(
  shown: Readonly<Shown> | null,
  close: () => void,
  open: (id: number) => void,
) {
  return useCallback(() => {
    if (shown?.kind === "item") {
      close();
      open(shown.itemId);
    }
  }, [close, open, shown]);
}
