import { drawnShelf } from "./drawn-shelf.ts";
import { isFiltered } from "./filters.ts";
import { drawnRows } from "./list-state.ts";
import { GhostTop } from "./ListParts.tsx";
import { Shelf } from "./Shelf.tsx";
import { stylePartsOf } from "./style-parts.ts";
import type { LibraryView } from "./use-library-view.ts";
import type { Look } from "./use-root.ts";
import { useShelf } from "./use-shelf.ts";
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
