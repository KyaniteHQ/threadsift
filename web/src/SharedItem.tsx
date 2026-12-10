import { ViewTransition, createContext, use } from "react";
import type { ReactNode } from "react";

import { SCREEN_TRANSITION } from "./routing.ts";

const ON_NAVIGATION = { [SCREEN_TRANSITION]: "lib-item", default: "none" } as const;

const GridItem = createContext<number | null>(null);

export function SharedItem({
  id,
  grid,
  children,
}: Readonly<{ id: number; grid: boolean; children: ReactNode }>) {
  return (
    <GridItem value={grid ? id : null}>
      <ViewTransition name={`lib-item-${String(id)}`} share={ON_NAVIGATION} default="none">
        {children}
      </ViewTransition>
    </GridItem>
  );
}

export function SharedTitle({ children }: Readonly<{ children: ReactNode }>) {
  const id = use(GridItem);
  if (id === null) return children;

  return (
    <ViewTransition name={`lib-title-${String(id)}`} share={ON_NAVIGATION} default="none">
      {children}
    </ViewTransition>
  );
}
