import { isFiltered } from "../base/filters.ts";
import { GhostTop } from "../frame/ListParts.tsx";
import { stylePartsOf } from "../frame/style-parts.ts";
import type { Look } from "../look/look.ts";
import { drawnShelf } from "../store/drawn-shelf.ts";
import { drawnRows } from "../store/list-state.ts";
import { useShelf } from "../store/use-shelf.ts";
import { Shelf } from "./Shelf.tsx";
import type { LibraryView } from "./use-library-view.ts";
import { WallPeek } from "./WallPeek.tsx";

export function LibraryTop({
  view: { library, listPane },
  look,
}: Readonly<{ view: LibraryView; look: Look }>) {
  const { list, filters } = library;
  const { shelf, another } = useShelf();
  const drawn = list.status === "ready" ? drawnShelf(list, shelf) : null;
  const cardImages = look.settings.images === "on";
  const { peek } = stylePartsOf(look);

  return (
    <>
      {list.status === "loading" && filters.view === "to-read" && !isFiltered(filters) ? (
        <GhostTop />
      ) : null}
      {list.status === "ready" && drawn !== null ? (
        <Shelf list={list} shelf={drawn} another={another} cardImages={cardImages} />
      ) : null}
      {list.status === "ready" && peek ? (
        <WallPeek
          items={list.known}
          resting={(drawn?.reading ?? null) === null ? (drawnRows(list)[0] ?? null) : null}
          cardImages={cardImages}
          pane={listPane}
        />
      ) : null}
    </>
  );
}
