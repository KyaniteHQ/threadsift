import { createContext, useContext } from "react";
import type { ComponentProps, ReactNode } from "react";

import { PasteBox } from "../paste/PasteBox.tsx";
import type { Paste } from "../paste/PasteBox.tsx";
import { useLibraryPaste } from "./use-library-paste.ts";
import type { LibraryView } from "./use-library-view.ts";

const PasteContext = createContext<Paste | null>(null);

export function LibraryPaste({
  view,
  focusOnMount,
  children,
}: Readonly<{ view: LibraryView; focusOnMount: boolean; children: ReactNode }>) {
  const paste = useLibraryPaste(view, focusOnMount);

  return <PasteContext value={paste}>{children}</PasteContext>;
}

export function LibraryPasteBox({
  place,
}: Readonly<{ place: ComponentProps<typeof PasteBox>["place"] }>) {
  const paste = useContext(PasteContext);

  return paste === null ? null : <PasteBox paste={paste} place={place} />;
}
