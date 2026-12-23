import { useCallback, useRef } from "react";

import type { CommentCount } from "../../src/core/contract/comment-view.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { OwnerOnly } from "./database-context.ts";
import { useDeleteItem } from "./DeleteItem.tsx";
import { Icon } from "./Icon.tsx";
import { jumpToComments } from "./jump-to-comments.ts";
import { Menu, MenuAction, MenuPopup, MenuTrigger } from "./Menu.tsx";
import { DELETE_LABEL, MORE_LABEL, commentsButtonLabels } from "./reader-text.ts";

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
            <MenuAction run={jump} leaves>
              {commentsButtonLabels(counts).full}
            </MenuAction>
          )}
          <MenuAction run={ask} leaves>
            {DELETE_LABEL}
          </MenuAction>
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
