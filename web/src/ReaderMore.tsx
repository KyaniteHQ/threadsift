import { useCallback, useRef } from "react";
import type { ReactNode, RefObject } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import { COMMENTS_TITLE } from "../../src/core/contract/reader-text.ts";
import { useVisitor } from "./database-context.ts";
import { useDeleteItem } from "./DeleteItem.tsx";
import { jumpToComments } from "./jump-to-comments.ts";
import { Menu, MenuAction, MenuPopup, MenuTrigger } from "./Menu.tsx";
import { DELETE_LABEL, MORE_LABEL } from "./reader-text.ts";
import { markLabel, shownState, useMark, useWishes } from "./use-marks.ts";

function MoreMenu({
  trigger,
  jumps,
  children,
}: Readonly<{
  trigger: RefObject<HTMLButtonElement | null>;
  jumps: boolean;
  children?: ReactNode;
}>) {
  const jump = useCallback(() => {
    if (trigger.current !== null) jumpToComments(trigger.current);
  }, [trigger]);

  return (
    <Menu>
      <MenuTrigger ref={trigger} className="btn-plain">
        {MORE_LABEL}
      </MenuTrigger>
      <MenuPopup>
        {jumps ? <MenuAction run={jump}>{COMMENTS_TITLE}</MenuAction> : null}
        {children}
      </MenuPopup>
    </Menu>
  );
}

interface MoreProps {
  readonly item: Item;
  readonly jumps: boolean;
  readonly remove: (item: Item) => Promise<void>;
}

function OwnerMore({ item, jumps, remove }: MoreProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const { ask, dialog } = useDeleteItem(item, remove, trigger);

  const mark = useMark();
  const state = shownState(item, useWishes());

  const toggle = useCallback(() => {
    mark(item, state !== "read");
    trigger.current?.focus();
  }, [item, mark, state]);

  return (
    <>
      <MoreMenu trigger={trigger} jumps={jumps}>
        <MenuAction run={toggle}>{markLabel(state)}</MenuAction>
        <MenuAction run={ask}>{DELETE_LABEL}</MenuAction>
      </MoreMenu>
      {dialog}
    </>
  );
}

export function ReaderMore(props: MoreProps) {
  const trigger = useRef<HTMLButtonElement>(null);

  if (!useVisitor()) return <OwnerMore {...props} />;

  return props.jumps ? <MoreMenu trigger={trigger} jumps /> : null;
}
