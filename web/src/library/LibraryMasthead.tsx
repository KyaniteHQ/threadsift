import { OwnerOnly } from "../data/database-context.ts";
import { Masthead } from "../frame/Masthead.tsx";
import { LibraryPasteBox } from "./LibraryPaste.tsx";
import { SkipButton } from "./SkipButton.tsx";
import type { LibraryView } from "./use-library-view.ts";

export function LibraryMasthead({
  view: { covered, empty, listPane, startOver },
}: Readonly<{ view: LibraryView }>) {
  return (
    <>
      <SkipButton pane={listPane} inert={covered} />
      <Masthead inert={covered} hidden={covered} startOver={startOver}>
        {empty ? null : (
          <OwnerOnly>
            <LibraryPasteBox place="masthead" />
          </OwnerOnly>
        )}
      </Masthead>
    </>
  );
}
