import { useId } from "react";
import type { ReactNode } from "react";

import { itemPath } from "../../src/core/contract/item-path.ts";
import type { Shelf as Places, ShelfItem } from "../../src/core/contract/shelf-contract.ts";
import { AnotherButton } from "./AnotherButton.tsx";
import { drawnShelf, shelfTexts } from "./drawn-shelf.ts";
import { InternalLink } from "./InternalLink.tsx";
import { ReadingBar, ReadingValue } from "./ItemRowLines.tsx";
import type { ListState, Ready } from "./list-state.ts";
import { SHELF_TEXT } from "./shelf-text.ts";
import type { ShownShelf } from "./shelf.ts";
import { ShelfTitle } from "./ShelfTitle.tsx";
import { useShelf } from "./use-shelf.ts";

type Placed = Readonly<{ list: Ready; item: ShelfItem }>;

function ContinueReading({ list, item }: Placed) {
  const { summary } = shelfTexts(list, item);

  return (
    <article className="shelf-lead">
      <h2 className="shelf-title">
        <ShelfTitle list={list} item={item} />
      </h2>
      {summary === null ? null : (
        <p className="shelf-sum" dir="auto">
          {summary}
        </p>
      )}
      <p className="shelf-progress">
        <ReadingBar item={item} />
        <ReadingValue item={item} />
      </p>
      <InternalLink className="btn btn-acc" to={itemPath(item.id)}>
        {SHELF_TEXT.continueReading}
      </InternalLink>
    </article>
  );
}

function Place({ heading, children }: Readonly<{ heading: string; children: ReactNode }>) {
  const id = useId();

  return (
    <section className="shelf-place" aria-labelledby={id}>
      <h2 id={id} className="shelf-heading">
        {heading}
      </h2>
      {children}
    </section>
  );
}

function NewToday({ list, items }: Readonly<{ list: Ready; items: Places["newToday"] }>) {
  return (
    <Place heading={SHELF_TEXT.newToday}>
      <ul role="list" className="shelf-new">
        {items.map((item) => (
          <li key={item.id}>
            <ShelfTitle list={list} item={item} />
          </li>
        ))}
      </ul>
    </Place>
  );
}

function OlderItem({
  list,
  item,
  alone,
  another,
}: Placed & Readonly<{ alone: boolean; another: ShownShelf["another"] }>) {
  return (
    <Place heading={SHELF_TEXT.older}>
      <div aria-live="polite">
        {alone ? null : (
          <h3 className="shelf-older">
            <ShelfTitle list={list} item={item} />
          </h3>
        )}
      </div>
      <AnotherButton another={another} />
    </Place>
  );
}

function ShelfPlaces({
  list,
  shelf: { reading, newToday, older },
  another,
}: Readonly<{ list: Ready; shelf: Places; another: ShownShelf["another"] }>) {
  return (
    <section className="shelf" aria-label={SHELF_TEXT.name}>
      {reading === null ? null : <ContinueReading list={list} item={reading} />}
      {newToday.length === 0 && older === null ? null : (
        <div className="shelf-side">
          {newToday.length === 0 ? null : <NewToday list={list} items={newToday} />}
          {older === null ? null : (
            <OlderItem
              list={list}
              item={older}
              alone={older.id === reading?.id}
              another={another}
            />
          )}
        </div>
      )}
    </section>
  );
}

export function Shelf({ list }: Readonly<{ list: ListState }>) {
  const { shelf, another } = useShelf();

  if (list.status !== "ready") return null;

  const drawn = drawnShelf(list, shelf);

  return drawn === null ? null : <ShelfPlaces list={list} shelf={drawn} another={another} />;
}
