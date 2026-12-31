import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";

const ROUNDING = 1;

export function Wide({
  name,
  className = "",
  children,
}: Readonly<{ name: string; className?: string; children: ReactNode }>) {
  const box = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);

  useLayoutEffect(() => {
    const element = box.current;

    if (element === null) return NOTHING;

    const observer = new ResizeObserver(() => {
      setScrolls(element.scrollWidth > element.clientWidth + ROUNDING);
    });

    for (const watched of [element, ...element.children]) observer.observe(watched);

    return () => {
      observer.disconnect();
    };
  }, []);

  const region = scrolls ? { role: "region", tabIndex: 0, "aria-label": name } : null;

  return (
    <div
      ref={box}
      dir="ltr"
      className={`overflow-x-auto wrap-normal ${className}`}
      data-wide
      {...region}
    >
      {children}
    </div>
  );
}
