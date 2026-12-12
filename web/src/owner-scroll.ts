import { watchNavigation } from "./reading-place.ts";

export interface Movement {
  readonly moved: () => boolean;
  readonly driven: () => boolean;
  readonly placed: () => void;
}

const SCROLL_KEYS: ReadonlySet<string> = new Set([
  " ",
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
]);

function layoutKeyOf(slot: HTMLElement): string {
  return `${String(slot.scrollHeight)}:${String(slot.clientHeight)}`;
}

function watchOwnerInput(slot: HTMLElement, signal: AbortSignal, arm: () => void): void {
  slot.addEventListener("wheel", arm, { passive: true, signal });
  slot.addEventListener("touchmove", arm, { passive: true, signal });
  slot.addEventListener(
    "keydown",
    (event) => {
      if (SCROLL_KEYS.has(event.key)) arm();
    },
    { signal },
  );
  slot.addEventListener(
    "pointerdown",
    (event) => {
      if (event.target === slot) arm();
    },
    { signal },
  );
}

export function watchOwnerScroll(slot: HTMLElement, signal: AbortSignal): Movement {
  let armed = false;
  let moved = false;
  let driven = false;
  let seenAt = slot.scrollTop;
  let layoutKey = layoutKeyOf(slot);
  const arm = (): void => {
    armed = true;
    driven = true;
    layoutKey = layoutKeyOf(slot);
  };
  const scrolledByOwner = (): boolean => armed && slot.scrollTop !== seenAt;

  watchOwnerInput(slot, signal, arm);
  slot.addEventListener(
    "scroll",
    () => {
      moved ||= scrolledByOwner();
      seenAt = slot.scrollTop;

      if (layoutKeyOf(slot) !== layoutKey) {
        driven = false;
        layoutKey = layoutKeyOf(slot);
      }
    },
    { passive: true, signal },
  );
  watchNavigation(slot, signal, () => {
    moved = true;
    arm();
  });

  return {
    moved: () => moved || scrolledByOwner(),
    driven: () => driven,
    placed: () => {
      armed = false;
      driven = false;
      seenAt = slot.scrollTop;
    },
  };
}
