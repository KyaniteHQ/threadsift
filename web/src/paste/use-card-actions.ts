import { useCallback } from "react";

import type { useGuard } from "../base/use-form.ts";
import type { SaveTarget } from "../store/api.ts";
import type { Origin, Shown } from "./shown.ts";
import type { SendMany } from "./use-many-links.ts";

export function useCardRetry(
  shown: Shown | null,
  guard: ReturnType<typeof useGuard>["guard"],
  saveValue: (target: SaveTarget, origin: Origin) => Promise<void>,
  sendMany: SendMany,
) {
  return useCallback(() => {
    if (shown?.kind === "item") {
      guard(() => saveValue({ kind: "paste", url: shown.url }, "card"));
    } else if (shown?.kind === "many") {
      guard(() => sendMany(shown.links, shown.progress));
    } else if (shown !== null) {
      guard(() => saveValue(shown.target, shown.origin === "field" ? "field" : "card"));
    }
  }, [guard, saveValue, sendMany, shown]);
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
