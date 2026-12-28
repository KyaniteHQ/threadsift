import type { KeyboardEvent } from "react";

type Press = Readonly<
  Pick<KeyboardEvent<HTMLInputElement>, "defaultPrevented" | "key" | "preventDefault"> & {
    currentTarget: Readonly<Pick<HTMLInputElement, "value">>;
    nativeEvent: Readonly<Pick<globalThis.KeyboardEvent, "isComposing">>;
  }
>;

export function clearOnEscape(event: Press, clear: () => void): void {
  if (
    event.key !== "Escape" ||
    event.defaultPrevented ||
    event.nativeEvent.isComposing ||
    event.currentTarget.value === ""
  ) {
    return;
  }

  event.preventDefault();
  clear();
}
