import { useCallback } from "react";

import { itemPath } from "../../src/core/contract/item-path.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { shareAddress } from "../../src/core/contract/share-address.ts";
import { saveLink } from "./api.ts";
import type { SaveTarget } from "./api.ts";
import { useNavigate } from "./navigate-context.ts";
import { usePaste } from "./use-paste.ts";
import type { PasteQueue, SaveOutcome } from "./use-paste.ts";

const NO_ITEMS: ReadonlyArray<Item> = [];
const NO_QUEUE: PasteQueue = { next: null, taken: () => {} };

async function save({ url }: SaveTarget): Promise<SaveOutcome> {
  const result = await saveLink(url);

  return result.kind === "item"
    ? { kind: "item", itemId: result.item.id, change: result.change }
    : { kind: "notice", notice: result.kind };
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

  return usePaste({
    save,
    focusOnMount: false,
    items: NO_ITEMS,
    queue: NO_QUEUE,
    open,
    toCard,
  });
}
