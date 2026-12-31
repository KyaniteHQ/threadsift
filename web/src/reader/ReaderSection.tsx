import { useId } from "react";
import type { ReactNode, RefObject } from "react";

import { HEADING_CLASS, SECTION_CLASS } from "./reader-class.ts";

export function ReaderSection({
  name,
  heading,
  children,
}: Readonly<{
  name: string;
  heading?: RefObject<HTMLHeadingElement | null>;
  children: ReactNode;
}>) {
  const id = useId();

  return (
    <section className={SECTION_CLASS} aria-labelledby={id}>
      <h2 ref={heading} id={id} className={HEADING_CLASS} tabIndex={-1}>
        {name}
      </h2>
      {children}
    </section>
  );
}
