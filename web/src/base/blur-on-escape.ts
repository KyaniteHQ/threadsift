import type { KeyboardEvent } from "react";

export function blurOnEscape(event: KeyboardEvent<HTMLTextAreaElement>): void {
  if (!event.defaultPrevented && event.key === "Escape") {
    event.preventDefault();
    event.currentTarget.blur();
  }
}
