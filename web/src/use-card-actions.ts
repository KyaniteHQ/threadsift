import { useCallback } from "react";

import type { SaveTarget } from "./api.ts";
import type { Shown } from "./paste-card.ts";
import type { useGuard } from "./use-form.ts";

export type CardOrigin = Readonly<{ kind: "card" } | { kind: "sheet-card"; seq: number }>;

export function useCardRetry(
  shown: Shown | null,
  host: HTMLElement,
  guard: ReturnType<typeof useGuard>["guard"],
  saveValue: (target: SaveTarget, origin: CardOrigin) => Promise<void>,
) {
  return useCallback(() => {
    if (shown !== null) {
      guard(() => {
        const modal = host.closest("dialog:modal") !== null;
        if (modal) host.querySelector<HTMLElement>(".paste-card")?.focus({ preventScroll: true });
        const target = shown.kind === "notice" ? shown.retry : null;
        return saveValue(
          target ?? { kind: "paste", url: shown.url },
          modal ? { kind: "sheet-card", seq: shown.seq } : { kind: "card" },
        );
      });
    }
  }, [guard, host, saveValue, shown]);
}

export function useOpenShown(
  shown: Readonly<Shown> | null,
  close: () => void,
  open: (id: number) => void,
  host: HTMLElement,
) {
  return useCallback(() => {
    if (shown?.kind === "item") {
      const sheet = host.closest("dialog:modal");
      if (sheet !== null) {
        const title = sheet.querySelector<HTMLElement>(".rd-title");
        title?.focus({ preventScroll: true });
        if (document.activeElement !== title) {
          sheet.querySelector<HTMLElement>(".rd-back")?.focus({ preventScroll: true });
        }
      }
      close();
      open(shown.itemId);
    }
  }, [close, host, open, shown]);
}
