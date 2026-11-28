import { type RefObject, useLayoutEffect } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";

const PROPERTY = "--sb";

export function useScrollbarWidth(scroller: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = scroller.current;
    const frame = element?.parentElement;

    if (element === null || element === undefined || frame === null || frame === undefined) {
      return NOTHING;
    }

    const measure = (): void => {
      frame.style.setProperty(PROPERTY, `${element.offsetWidth - element.clientWidth}px`);
    };

    measure();

    const observer = new ResizeObserver(measure);

    observer.observe(element);

    return () => {
      observer.disconnect();
      frame.style.removeProperty(PROPERTY);
    };
  }, [scroller]);
}
