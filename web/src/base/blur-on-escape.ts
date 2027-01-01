import type { KeyboardEvent } from "react";

export function blurOnEscape(event: KeyboardEvent<HTMLTextAreaElement>): void {
  if (event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing) {
    event.preventDefault();
    event.currentTarget.blur();
  }
}
