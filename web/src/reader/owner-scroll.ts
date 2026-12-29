import { watchNavigation } from "./reading-place.ts";

export interface Movement {
  readonly moved: () => boolean;
  readonly moving: () => boolean;
  readonly unseen: () => boolean;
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
  let moving = false;
  let driven = false;
  let seenAt = slot.scrollTop;
  let layoutKey = layoutKeyOf(slot);
  const sameLayout = (): boolean => layoutKeyOf(slot) === layoutKey;
  const arm = (): void => {
    driven &&= sameLayout();
    armed = true;
    layoutKey = layoutKeyOf(slot);
  };
  const scrolledByOwner = (): boolean => armed && slot.scrollTop !== seenAt;
  const scrolledInPlace = (): boolean => scrolledByOwner() && sameLayout();

  watchOwnerInput(slot, signal, arm);
  slot.addEventListener(
    "scroll",
    () => {
      const key = layoutKeyOf(slot);
      const same = key === layoutKey;
      moving = scrolledByOwner();
      moved ||= moving;
      driven = same && (moving || driven);
      armed &&= same;
      seenAt = slot.scrollTop;
      layoutKey = key;
    },
    { passive: true, signal },
  );
  watchNavigation(slot, signal, () => {
    moved = true;
    arm();
  });

  return {
    moved: () => moved || scrolledByOwner(),
    moving: () => moving || scrolledByOwner(),
    unseen: scrolledByOwner,
    driven: () => (driven && sameLayout()) || scrolledInPlace(),
    placed: () => {
      armed = false;
      driven = false;
      seenAt = slot.scrollTop;
    },
  };
}
