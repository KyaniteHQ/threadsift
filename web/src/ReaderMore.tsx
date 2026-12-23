import { useCallback, useRef } from "react";

import type { CommentCount } from "../../src/core/contract/comment-view.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { OwnerOnly } from "./database-context.ts";
import { DELETE_LABEL } from "./delete-text.ts";
import { Icon } from "./Icon.tsx";
import { jumpToComments } from "./jump-to-comments.ts";
import { Menu, MenuAction, MenuPopup, MenuTrigger } from "./Menu.tsx";
import { MORE_LABEL, commentsButtonLabels } from "./reader-text.ts";
import { markLabel, shownState, useMark, useWishes } from "./use-marks.ts";

function OwnerMore({
  item,
  counts,
  remove,
}: Readonly<{
  item: Item;
  counts: CommentCount | null;
  remove: (item: Item) => void;
}>) {
  const trigger = useRef<HTMLButtonElement>(null);
  const mark = useMark();
  const state = shownState(item, useWishes());

  const toggle = useCallback(() => {
    mark(item, state !== "read");
    trigger.current?.focus();
  }, [item, mark, state]);

  const deleteIt = useCallback(() => {
    remove(item);
  }, [item, remove]);

  const jump = useCallback(() => {
    if (trigger.current !== null) jumpToComments(trigger.current);
  }, []);

  return (
    <Menu>
      <MenuTrigger ref={trigger} className="btn-plain rd-act rd-more" label={MORE_LABEL}>
        <Icon name="more" className="ic" />
      </MenuTrigger>
      <MenuPopup>
        {counts === null ? null : (
          <MenuAction run={jump}>{commentsButtonLabels(counts).full}</MenuAction>
        )}
        <MenuAction run={toggle}>{markLabel(state)}</MenuAction>
        <MenuAction run={deleteIt}>{DELETE_LABEL}</MenuAction>
      </MenuPopup>
    </Menu>
  );
}

export function ReaderMore(props: Parameters<typeof OwnerMore>[0]) {
  return (
    <OwnerOnly>
      <OwnerMore {...props} />
    </OwnerOnly>
  );
}
