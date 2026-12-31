import { createContext, useContext } from "react";
import type { ComponentProps, ReactNode } from "react";

import { PasteBox } from "../paste/PasteBox.tsx";
import { Notices } from "./Notices.tsx";
import { ServiceLines } from "./ServiceLines.tsx";
import { useLibraryPaste } from "./use-library-paste.ts";
import type { LibraryView } from "./use-library-view.ts";
import { WaitingLinks } from "./WaitingLinks.tsx";

const PasteContext = createContext<Readonly<ReturnType<typeof useLibraryPaste>> | null>(null);

export function LibraryPaste({
  view,
  focusOnMount,
  children,
}: Readonly<{ view: LibraryView; focusOnMount: boolean; children: ReactNode }>) {
  const links = useLibraryPaste(view, focusOnMount);

  return <PasteContext value={links}>{children}</PasteContext>;
}

export function LibraryPasteBox({
  place,
}: Readonly<{ place: ComponentProps<typeof PasteBox>["place"] }>) {
  const links = useContext(PasteContext);

  return links === null ? null : <PasteBox paste={links.paste} place={place} />;
}

export function LibraryWaitingLinks() {
  const links = useContext(PasteContext);

  return links === null ? null : (
    <>
      <ServiceLines services={links.waiting.services} />
      <Notices
        notices={links.waiting.notices}
        now={links.waiting.readAt}
        dismiss={links.waiting.dismiss}
      />
      <WaitingLinks {...links} />
    </>
  );
}
