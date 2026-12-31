import type { Ref } from "react";

import { DoorTitle } from "./AuthShell.tsx";

export type RevealPlace = "door" | "setting";

export function RevealTitle({
  place,
  id,
  ref,
  children,
}: Readonly<{
  place: RevealPlace;
  id: string;
  ref?: Ref<HTMLHeadingElement>;
  children: string;
}>) {
  return place === "door" ? (
    <DoorTitle id={id} ref={ref}>
      {children}
    </DoorTitle>
  ) : (
    <h3 id={id} ref={ref} tabIndex={-1} className="text-body font-ctl outline-none wrap-anywhere">
      {children}
    </h3>
  );
}
