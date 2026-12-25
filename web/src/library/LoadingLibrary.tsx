import { GhostTop, LoadingItems } from "../frame/ListParts.tsx";
import { Masthead } from "../frame/Masthead.tsx";
import { screenTitle } from "../frame/screens.ts";
import { PagePaste } from "../paste/PagePaste.tsx";

export function LoadingLibrary() {
  return (
    <>
      <title>{screenTitle("library")}</title>
      <Masthead inert>
        <PagePaste />
      </Masthead>
      <div className="lib">
        <main className="lib-main" aria-busy="true">
          <GhostTop />
          <div className="tools" />
          <div className="lib-body">
            <LoadingItems />
          </div>
        </main>
      </div>
    </>
  );
}
