import { useId, useMemo } from "react";
import type { ComponentProps, RefObject } from "react";

import { DEFAULT_SORT } from "../../../src/core/contract/item-contract.ts";
import type { ItemSort } from "../../../src/core/contract/item-contract.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { ITEMS_LABEL } from "../base/text.ts";
import { SharedItem } from "../frame/SharedItem.tsx";
import { ageGroups } from "./age-groups.ts";
import { ItemRow } from "./ItemRow.tsx";

const EAGER_ROWS = 8;

export interface RowProps extends Pick<
  ComponentProps<typeof ItemRow>,
  "cardImages" | "attention" | "actions"
> {
  readonly openId: number | null;
}

interface GroupProps {
  readonly items: ReadonlyArray<Item>;
  readonly sort: ItemSort;
  readonly loadedAt: number;
  readonly words: ReadonlyArray<string> | null;
  readonly eager: ReadonlyArray<number>;
  readonly shared: Readonly<RowProps>;
}

function Rows({ items, sort, loadedAt, words, eager, shared }: Readonly<GroupProps>) {
  const { openId, attention, cardImages, actions } = shared;

  return items.map((item) => {
    const row = (
      <ItemRow
        item={item}
        sort={sort}
        now={loadedAt}
        words={words}
        cardImages={cardImages}
        eager={eager.includes(item.id)}
        attention={item.id === attention?.id ? attention : null}
        actions={actions}
      />
    );

    return (
      <li key={item.id}>
        {item.id === openId ? row : <SharedItem id={item.id}>{row}</SharedItem>}
      </li>
    );
  });
}

function Group({ label, ...rows }: Readonly<GroupProps & { label: string | null }>) {
  const headingId = useId();

  return (
    <section className="it-group" aria-labelledby={headingId}>
      <h2 id={headingId} className={label === null ? "vh" : "it-day"}>
        {label ?? ITEMS_LABEL}
      </h2>
      <ol role="list" className="it-list">
        <Rows {...rows} />
      </ol>
    </section>
  );
}

export function ItemGroups({
  ref,
  items,
  sort,
  loadedAt,
  words,
  heading,
  shared,
}: Readonly<
  Omit<GroupProps, "eager"> & { ref: RefObject<HTMLDivElement | null>; heading: string | null }
>) {
  const covered = shared.openId !== null;
  const eager = useMemo(
    () => (covered ? [] : items.slice(0, EAGER_ROWS).map(({ id }) => id)),
    [covered, items],
  );
  const grouped = words === null && sort === DEFAULT_SORT;
  const groups = useMemo(
    () =>
      (grouped ? ageGroups(items, loadedAt) : [{ label: heading, items }]).filter(
        (group) => group.items.length > 0,
      ),
    [grouped, heading, items, loadedAt],
  );

  return (
    <div ref={ref} className="it-groups" data-dated={grouped ? undefined : true}>
      {groups.map((group) => (
        <Group
          key={group.label}
          label={group.label}
          items={group.items}
          sort={sort}
          loadedAt={loadedAt}
          words={words}
          eager={eager}
          shared={shared}
        />
      ))}
    </div>
  );
}
