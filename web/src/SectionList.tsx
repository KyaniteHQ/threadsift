import { Fragment } from "react";

import type { SectionEntry } from "./settings-part.ts";

export function SectionList<State>({
  entries,
  state,
}: Readonly<{ entries: ReadonlyArray<SectionEntry<State>>; state: State }>) {
  return entries.map(({ link, draw }) => <Fragment key={link.id}>{draw(state)}</Fragment>);
}
