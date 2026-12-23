import { useCallback } from "react";

import { itemPath } from "../../src/core/contract/item-path.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { shareAddress } from "../../src/core/contract/share-address.ts";
import { saveLink } from "./api.ts";
import type { SaveTarget } from "./api.ts";
import { OwnerOnly } from "./database-context.ts";
import { useLibraryStore } from "./library-store.ts";
import { useNavigate } from "./navigate-context.ts";
import { PasteBox } from "./PasteBox.tsx";
import { usePaste } from "./use-paste.ts";
import type { PasteQueue, SaveOutcome } from "./use-paste.ts";

const NO_ITEMS: ReadonlyArray<Item> = [];
const NO_QUEUE: PasteQueue = { next: null, taken: () => {} };

function OwnerPaste() {
  const navigate = useNavigate();
  const { deletions } = useLibraryStore();

  const save = useCallback(
    async ({ url }: SaveTarget): Promise<SaveOutcome> => {
      const result = await saveLink(url);

      if (result.kind !== "item") return { kind: "notice", notice: result.kind };

      const { change, item } = result;

      if (change === "added") {
        navigate(shareAddress({ kind: "saved", id: item.id, refreshed: false }));
      } else if (!deletions.hidden().has(item.id)) {
        navigate(itemPath(item.id));
      }

      return { kind: "item", itemId: item.id, change };
    },
    [deletions, navigate],
  );

  const open = useCallback(
    (id: number) => {
      navigate(itemPath(id));
    },
    [navigate],
  );

  const paste = usePaste({ save, focusOnMount: false, items: NO_ITEMS, queue: NO_QUEUE, open });

  return <PasteBox paste={paste} place="masthead" />;
}

export function PagePaste() {
  return (
    <OwnerOnly>
      <OwnerPaste />
    </OwnerOnly>
  );
}
