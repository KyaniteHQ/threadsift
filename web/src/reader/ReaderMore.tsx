import { useCallback, useRef } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { COMMENTS_TITLE } from "../../../src/core/contract/reader-text.ts";
import { useVisitor } from "../data/database-context.ts";
import { Menu, MenuAction, MenuPopup, MenuTrigger } from "../frame/Menu.tsx";
import { DELETE_LABEL } from "../store/delete-text.ts";
import { jumpToPart } from "./jump-to-part.ts";
import type { ReaderPart } from "./jump-to-part.ts";
import { useArrival } from "./place-arrival.ts";
import { MINE_LABEL, MORE_LABEL } from "./reader-text.ts";

const PART_LABELS = { comments: COMMENTS_TITLE, mine: MINE_LABEL } as const;

function Jump({ part, go }: Readonly<{ part: ReaderPart; go: (part: ReaderPart) => void }>) {
  const run = useCallback(() => {
    go(part);
  }, [go, part]);

  return <MenuAction run={run}>{PART_LABELS[part]}</MenuAction>;
}

export function ReaderMore({
  item,
  toComments,
  toMine,
  remove,
}: Readonly<{
  item: Item;
  toComments: boolean;
  toMine: boolean;
  remove: (item: Item) => void;
}>) {
  const visitor = useVisitor();
  const trigger = useRef<HTMLButtonElement>(null);
  const { end } = useArrival();

  const go = useCallback(
    (part: ReaderPart) => {
      end();
      if (trigger.current !== null) jumpToPart(trigger.current, part);
    },
    [end],
  );

  const deleteIt = useCallback(() => {
    remove(item);
  }, [item, remove]);

  if (visitor && !toComments && !toMine) return null;

  return (
    <Menu>
      <MenuTrigger ref={trigger} className="btn-plain">
        {MORE_LABEL}
      </MenuTrigger>
      <MenuPopup>
        {toComments ? <Jump part="comments" go={go} /> : null}
        {toMine ? <Jump part="mine" go={go} /> : null}
        {visitor ? null : <MenuAction run={deleteIt}>{DELETE_LABEL}</MenuAction>}
      </MenuPopup>
    </Menu>
  );
}
