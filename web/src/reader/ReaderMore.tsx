import { useCallback, useRef, useState } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { COMMENTS_TITLE } from "../../../src/core/contract/reader-text.ts";
import { useVisitor } from "../data/database-context.ts";
import { Menu, MenuAction, MenuPopup, MenuTrigger } from "../frame/Menu.tsx";
import { DELETE_LABEL } from "../store/delete-text.ts";
import { isPast, jumpToPart, returnTo } from "./jump-to-part.ts";
import type { ReaderPart } from "./jump-to-part.ts";
import { useArrival } from "./place-arrival.ts";
import { MINE_LABEL, MORE_LABEL, RETURN_LABEL } from "./reader-text.ts";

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
  const [place, setPlace] = useState<number | null>(null);
  const { end } = useArrival();

  const go = useCallback(
    (part: ReaderPart) => {
      end();

      const left = trigger.current === null ? null : jumpToPart(trigger.current, part);

      if (left !== null) setPlace((held) => (left.inText ? left.top : (held ?? left.top)));
    },
    [end],
  );

  const goBack = useCallback(() => {
    if (trigger.current !== null && place !== null) returnTo(trigger.current, place);

    setPlace(null);
  }, [place]);

  const forgetPassed = useCallback(
    (open: boolean) => {
      if (!open || trigger.current === null || place === null) return;

      if (!isPast(trigger.current, place)) setPlace(null);
    },
    [place],
  );

  const deleteIt = useCallback(() => {
    remove(item);
  }, [item, remove]);

  if (visitor && !toComments && !toMine) return null;

  return (
    <Menu onOpenChange={forgetPassed}>
      <MenuTrigger ref={trigger} className="btn-plain">
        {MORE_LABEL}
      </MenuTrigger>
      <MenuPopup>
        {place === null ? null : <MenuAction run={goBack}>{RETURN_LABEL}</MenuAction>}
        {toComments ? <Jump part="comments" go={go} /> : null}
        {toMine ? <Jump part="mine" go={go} /> : null}
        {visitor ? null : <MenuAction run={deleteIt}>{DELETE_LABEL}</MenuAction>}
      </MenuPopup>
    </Menu>
  );
}
