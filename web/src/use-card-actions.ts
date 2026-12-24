import { useCallback } from "react";

import type { SaveTarget } from "./api.ts";
import type { Origin, Shown } from "./shown.ts";
import type { useGuard } from "./use-form.ts";

export function useCardRetry(
  shown: Shown | null,
  guard: ReturnType<typeof useGuard>["guard"],
  saveValue: (target: SaveTarget, origin: Origin) => Promise<void>,
) {
  return useCallback(() => {
    if (shown?.kind === "item") {
      guard(() => saveValue({ kind: "paste", url: shown.url }, "card"));
    } else if (shown !== null) {
      guard(() => saveValue(shown.target, shown.origin === "field" ? "field" : "card"));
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
