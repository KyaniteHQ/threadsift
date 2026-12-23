import { drawnShelf } from "./drawn-shelf.ts";
import { isFiltered } from "./filters.ts";
import type { Filtering } from "./Filters.tsx";
import { drawnRows } from "./list-state.ts";
import { GhostTop } from "./ListParts.tsx";
import { Shelf } from "./Shelf.tsx";
import { stylePartsOf } from "./style-parts.ts";
import { TopicCovers } from "./TopicCovers.tsx";
import type { LibraryView } from "./use-library-view.ts";
import type { Look } from "./use-root.ts";
import { useShelf } from "./use-shelf.ts";
import { WallPeek } from "./WallPeek.tsx";

export function LibraryTop({
  view: { library, listPane },
  look,
  filtering,
}: Readonly<{ view: LibraryView; look: Look; filtering: Filtering | null }>) {
  const { list, filters } = library;
  const { shelf, another } = useShelf();
  const drawn = list.status === "ready" ? drawnShelf(list, shelf) : null;
  const cardImages = look.settings.images === "on";
  const { newFirst, peek, topicCovers } = stylePartsOf(look);

  return (
    <>
      {list.status === "loading" && filters.view === "to-read" && !isFiltered(filters) ? (
        <GhostTop look={look} />
      ) : null}
      {list.status === "ready" && drawn !== null ? (
        <Shelf
          list={list}
          shelf={drawn}
          another={another}
          cardImages={cardImages}
          newFirst={newFirst}
        />
      ) : null}
      {list.status === "ready" && peek ? (
        <WallPeek
          items={list.known}
          resting={(drawn?.reading ?? null) === null ? (drawnRows(list)[0] ?? null) : null}
          cardImages={cardImages}
          pane={listPane}
        />
      ) : null}
      {topicCovers && filtering !== null ? (
        <TopicCovers
          filtering={filtering}
          pictures={cardImages && !look.wide ? list.known : null}
        />
      ) : null}
    </>
  );
}
