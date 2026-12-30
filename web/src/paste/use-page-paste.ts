import { useCallback, useMemo, useState } from "react";

import { itemPath } from "../../../src/core/contract/item-path.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { shareAddress } from "../../../src/core/contract/share-address.ts";
import { useNavigate, useRoute } from "../base/navigate-context.ts";
import { usePolling } from "../base/use-polling.ts";
import { fetchItem, saveLink } from "../store/api.ts";
import type { SaveTarget } from "../store/api.ts";
import { useLibraryStore } from "../store/library-store.ts";
import { usePaste } from "./use-paste.ts";
import type { PasteQueue, SaveOutcome } from "./use-paste.ts";

const NO_ITEMS: ReadonlyArray<Item> = [];
const NO_QUEUE: PasteQueue = { next: null, taken: () => {} };

type Saved = Readonly<{ visit: number; item: Item }>;

function useSavedHere() {
  const { visit } = useRoute();
  const { deletions } = useLibraryStore();
  const [saved, setSaved] = useState<Saved | null>(null);
  const item = saved?.visit === visit ? saved.item : null;

  const save = useCallback(
    async (target: SaveTarget): Promise<SaveOutcome> => {
      const result = await saveLink(target);

      if (result.kind !== "item") return { kind: "notice", notice: result.kind };

      const { id } = result.item;

      if (deletions.hidden().get(id) === "sending") setSaved({ visit, item: result.item });

      return { kind: "item", itemId: id, change: result.change };
    },
    [deletions, visit],
  );

  const read = async (signal: AbortSignal): Promise<void> => {
    if (item === null) return;

    const found = await fetchItem(item.id, signal);

    if (!signal.aborted) setSaved(found === "gone" ? null : { visit, item: found });
  };

  return { item, save, read };
}

export function usePagePaste() {
  const navigate = useNavigate();

  const open = useCallback(
    (id: number) => {
      navigate(itemPath(id));
    },
    [navigate],
  );

  const toCard = useCallback(
    (id: number) => {
      navigate(shareAddress({ kind: "saved", id, refreshed: false }));
    },
    [navigate],
  );

  const { item, save, read } = useSavedHere();
  const items = useMemo(() => (item === null ? NO_ITEMS : [item]), [item]);

  const paste = usePaste({
    save,
    focusOnMount: false,
    items,
    queue: NO_QUEUE,
    open,
    toCard,
    landed: NOTHING,
  });

  const { shown, face } = paste;
  const onCard = face !== null && shown?.kind === "item";

  usePolling(onCard && item?.status === "processing", read);

  return paste;
}
