import { useCallback } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import { useLoadedDatabase } from "./database-context.ts";
import type { Attention } from "./ItemRow.tsx";
import type { Writes } from "./library.ts";
import { forgetDrafts } from "./note-draft.ts";
import { DELETED } from "./reader-text.ts";
import type { Route } from "./routing.ts";
import { useLatest } from "./use-latest.ts";

const PASTE_FIELD = ".paste-row input";

export function useDeletion({
  route,
  attend,
  announce,
  appOf,
  remove,
}: Readonly<{
  route: Route;
  attend: (attention: Attention) => void;
  announce: (text: string) => void;
  appOf: () => Element | null;
  remove: Writes["remove"];
}>): (item: Item) => Promise<void> {
  const { leave } = route;
  const opened = useLatest(route.openId);
  const database = useLoadedDatabase();

  return useCallback(
    async (item: Item): Promise<void> => {
      announce("");

      let left = false;

      const survivor = await remove(item.id, (next) => {
        forgetDrafts(database, item.id);

        if (opened.current !== item.id) return;

        left = true;
        leave();
        attend(next === null ? null : { id: next, focus: true });
        announce(DELETED);
      });

      if (survivor === null && left) {
        appOf()?.querySelector<HTMLElement>(PASTE_FIELD)?.focus();
      }
    },
    [announce, appOf, attend, database, leave, opened, remove],
  );
}
