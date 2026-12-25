import type { KeyboardEvent } from "react";

type Press = Readonly<
  Pick<KeyboardEvent<HTMLInputElement>, "key" | "preventDefault"> & {
    currentTarget: Readonly<Pick<HTMLInputElement, "value">>;
    nativeEvent: Readonly<Pick<globalThis.KeyboardEvent, "isComposing">>;
  }
>;

export function clearOnEscape(event: Press, clear: () => void): void {
  if (event.key !== "Escape" || event.nativeEvent.isComposing || event.currentTarget.value === "") {
    return;
  }

  event.preventDefault();
  clear();
}
