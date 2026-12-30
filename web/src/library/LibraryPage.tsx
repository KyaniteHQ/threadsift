import { isSearching } from "../base/filters.ts";
import { LOAD_FAILED } from "../base/text.ts";
import { RetryNotice } from "../frame/RetryRegions.tsx";
import { LibraryNotLoaded } from "../frame/Unreachable.tsx";
import type { Look } from "../look/look.ts";
import { useKeptItemFocus } from "../store/item-focus.ts";
import { useLibraryStore } from "../store/library-store.ts";
import { readFor } from "../store/list-state.ts";
import { EmptyLibrary } from "./EmptyLibrary.tsx";
import { LibraryContents } from "./LibraryContents.tsx";
import { LibraryWaitingLinks } from "./LibraryPaste.tsx";
import { Tidied } from "./Tidied.tsx";
import type { LibraryView } from "./use-library-view.ts";

function ListTrouble({ view: { library, actions } }: Readonly<{ view: LibraryView }>) {
  const { list } = library;
  const { items } = useLibraryStore();

  return (
    <RetryNotice
      failed={
        list.status === "failed" || (list.status === "ready" && list.more === "reload-failed")
      }
      text={LOAD_FAILED}
      action={list.status === "ready" ? items.reload : actions.retryAndKeepPlace}
    />
  );
}

export function LibraryPage({
  view,
  look,
  openId,
}: Readonly<{ view: LibraryView; look: Look; openId: number | null }>) {
  const { library, actions, covered, counts, listPane } = view;
  const { list } = library;
  const searching = !view.empty && isSearching({ ...library.chosen, q: library.searchText });
  const focus = useKeptItemFocus(listPane);

  if (list.status === "failed" && counts === null) {
    return <LibraryNotLoaded pane={listPane} covered={covered} retry={actions.retryAndKeepPlace} />;
  }

  return (
    <div className="lib" inert={covered}>
      <main
        {...focus}
        ref={listPane}
        className="lib-main"
        tabIndex={-1}
        aria-busy={!readFor(list, library.query) && list.status !== "failed"}
      >
        <ListTrouble view={view} />
        {view.empty ? <EmptyLibrary providerSaved={counts?.providerSaved ?? true} /> : null}
        {searching || view.empty ? null : <Tidied />}
        {searching ? null : <LibraryWaitingLinks />}
        {view.empty ? null : <LibraryContents view={view} look={look} openId={openId} />}
      </main>
    </div>
  );
}
