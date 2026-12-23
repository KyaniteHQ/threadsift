import { useCallback, useRef } from "react";

import type { CommentCount } from "../../src/core/contract/comment-view.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { OwnerOnly } from "./database-context.ts";
import { useDeleteItem } from "./DeleteItem.tsx";
import { Icon } from "./Icon.tsx";
import { jumpToComments } from "./jump-to-comments.ts";
import { Menu, MenuAction, MenuPopup, MenuTrigger } from "./Menu.tsx";
import { DELETE_LABEL, MORE_LABEL, commentsButtonLabels } from "./reader-text.ts";
import { markLabel, shownState, useMark, useWishes } from "./use-marks.ts";

function OwnerMore({
  item,
  counts,
  remove,
}: Readonly<{
  item: Item;
  counts: CommentCount | null;
  remove: (item: Item) => Promise<void>;
}>) {
  const trigger = useRef<HTMLButtonElement>(null);
  const { ask, dialog } = useDeleteItem(item, remove, trigger);

  const mark = useMark();
  const state = shownState(item, useWishes());

  const toggle = useCallback(() => {
    mark(item, state !== "read");
    trigger.current?.focus();
  }, [item, mark, state]);

  const jump = useCallback(() => {
    if (trigger.current !== null) jumpToComments(trigger.current);
  }, []);

  return (
    <>
      <Menu>
        <MenuTrigger ref={trigger} className="btn-plain rd-act rd-more" label={MORE_LABEL}>
          <Icon name="more" className="ic" />
        </MenuTrigger>
        <MenuPopup>
          {counts === null ? null : (
            <MenuAction run={jump}>{commentsButtonLabels(counts).full}</MenuAction>
          )}
          <MenuAction run={toggle}>{markLabel(state)}</MenuAction>
          <MenuAction run={ask}>{DELETE_LABEL}</MenuAction>
        </MenuPopup>
      </Menu>
      {dialog}
    </>
  );
}

export function ReaderMore(props: Parameters<typeof OwnerMore>[0]) {
  return (
    <OwnerOnly>
      <OwnerMore {...props} />
    </OwnerOnly>
  );
}
