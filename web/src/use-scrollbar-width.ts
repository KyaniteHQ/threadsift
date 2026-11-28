import { type RefObject, useLayoutEffect } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";

const PROPERTY = "--sb";
const PROBE_STYLE =
  "position:absolute;visibility:hidden;width:100px;height:100px;overflow:auto;scrollbar-gutter:stable";

export function useScrollbarWidth(frame: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = frame.current;

    if (element === null) {
      return NOTHING;
    }

    const measure = (): void => {
      const probe = document.createElement("div");

      probe.style.cssText = PROBE_STYLE;
      element.append(probe);
      element.style.setProperty(PROPERTY, `${probe.offsetWidth - probe.clientWidth}px`);
      probe.remove();
    };

    measure();
    window.addEventListener("resize", measure);

    return () => {
      window.removeEventListener("resize", measure);
      element.style.removeProperty(PROPERTY);
    };
  }, [frame]);
}
