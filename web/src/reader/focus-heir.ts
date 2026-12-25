import type { RefCallback } from "react";

import { handOverFocus } from "./jump-to-comments.ts";

export const focusHeir: RefCallback<HTMLElement> = (control) => () => {
  if (control?.contains(document.activeElement) === true) {
    const heir = control.closest(".reader")?.querySelector<HTMLElement>(".rd-act");

    if (heir !== null && heir !== undefined) handOverFocus(heir);
  }
};
