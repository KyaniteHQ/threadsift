import { OwnerOnly } from "./database-context.ts";
import { LibraryPasteBox } from "./LibraryPaste.tsx";
import { Masthead } from "./Masthead.tsx";
import { SkipButton } from "./SkipButton.tsx";
import type { LibraryView } from "./use-library-view.ts";

export function LibraryMasthead({
  view: { covered, empty, listPane },
}: Readonly<{ view: LibraryView }>) {
  return (
    <>
      <SkipButton pane={listPane} inert={covered} />
      <Masthead inert={covered} hidden={covered}>
        {empty ? null : (
          <OwnerOnly>
            <LibraryPasteBox place="masthead" />
          </OwnerOnly>
        )}
      </Masthead>
    </>
  );
}
