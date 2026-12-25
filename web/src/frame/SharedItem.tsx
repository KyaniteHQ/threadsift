import { ViewTransition } from "react";
import type { ReactNode } from "react";

import { SCREEN_TRANSITION } from "../base/routing.ts";

const ON_NAVIGATION = { [SCREEN_TRANSITION]: "lib-item", default: "none" } as const;

export function SharedItem({ id, children }: Readonly<{ id: number; children: ReactNode }>) {
  return (
    <ViewTransition name={`lib-item-${String(id)}`} share={ON_NAVIGATION} default="none">
      {children}
    </ViewTransition>
  );
}
