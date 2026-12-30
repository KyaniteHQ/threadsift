import { useCallback, useRef } from "react";
import type { ReactNode, RefObject } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { COMMENTS_TITLE } from "../../../src/core/contract/reader-text.ts";
import { useVisitor } from "../data/database-context.ts";
import { Menu, MenuAction, MenuPopup, MenuTrigger } from "../frame/Menu.tsx";
import { DELETE_LABEL } from "../store/delete-text.ts";
import { jumpToComments } from "./jump-to-comments.ts";
import { useArrival } from "./place-arrival.ts";
import { MORE_LABEL } from "./reader-text.ts";

function MoreMenu({
  trigger,
  jumps,
  children,
}: Readonly<{
  trigger: RefObject<HTMLButtonElement | null>;
  jumps: boolean;
  children?: ReactNode;
}>) {
  const { end } = useArrival();

  const jump = useCallback(() => {
    end();
    if (trigger.current !== null) jumpToComments(trigger.current);
  }, [end, trigger]);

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
  readonly remove: (item: Item) => void;
}

function OwnerMore({ item, jumps, remove }: MoreProps) {
  const trigger = useRef<HTMLButtonElement>(null);

  const deleteIt = useCallback(() => {
    remove(item);
  }, [item, remove]);

  return (
    <MoreMenu trigger={trigger} jumps={jumps}>
      <MenuAction run={deleteIt}>{DELETE_LABEL}</MenuAction>
    </MoreMenu>
  );
}

export function ReaderMore(props: MoreProps) {
  const trigger = useRef<HTMLButtonElement>(null);

  if (!useVisitor()) return <OwnerMore {...props} />;

  return props.jumps ? <MoreMenu trigger={trigger} jumps /> : null;
}
