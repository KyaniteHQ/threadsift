import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

export function useRevealed(card: Readonly<RefObject<HTMLElement | null>>, opened: number): void {
  const revealed = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (revealed.current === opened) return;

    revealed.current = opened;
    card.current?.scrollIntoView({ block: "nearest" });
  }, [card, opened]);
}
