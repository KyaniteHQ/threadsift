import { GhostTop, LoadingItems } from "./ListParts.tsx";
import { Masthead } from "./Masthead.tsx";
import { PagePaste } from "./PagePaste.tsx";
import { screenTitle } from "./screens.ts";
import type { Look } from "./use-root.ts";

export function LoadingLibrary({ look }: Readonly<{ look: Look }>) {
  return (
    <>
      <title>{screenTitle("library")}</title>
      <Masthead inert>
        <PagePaste />
      </Masthead>
      <div className="lib">
        <main className="lib-main" aria-busy="true">
          <GhostTop look={look} />
          <div className="tools" />
          <div className="lib-body">
            <LoadingItems />
          </div>
        </main>
      </div>
    </>
  );
}
