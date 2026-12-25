import { OwnerOnly } from "../data/database-context.ts";
import { PasteBox } from "./PasteBox.tsx";
import { usePagePaste } from "./use-page-paste.ts";

function OwnerPaste() {
  return <PasteBox paste={usePagePaste()} place="masthead" />;
}

export function PagePaste() {
  return (
    <OwnerOnly>
      <OwnerPaste />
    </OwnerOnly>
  );
}
