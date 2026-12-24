import { GhostTop, LoadingItems } from "./ListParts.tsx";
import { Masthead } from "./Masthead.tsx";
import { PagePaste } from "./PagePaste.tsx";
import { screenTitle } from "./screens.ts";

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
