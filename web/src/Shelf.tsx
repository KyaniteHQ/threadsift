import { useId } from "react";
import type { ReactNode } from "react";

import { itemPath } from "../../src/core/contract/item-path.ts";
import type { Shelf as Places, ShelfItem } from "../../src/core/contract/shelf-contract.ts";
import { AnotherButton } from "./AnotherButton.tsx";
import { shelfFace } from "./drawn-shelf.ts";
import { InternalLink } from "./InternalLink.tsx";
import { ItemArt } from "./ItemArt.tsx";
import { ReadingBar, ReadingValue } from "./ItemRowLines.tsx";
import type { Ready } from "./list-state.ts";
import { SHELF_TEXT } from "./shelf-text.ts";
import type { ShownShelf } from "./shelf.ts";
import { ShelfTitle } from "./ShelfTitle.tsx";

type Placed = Readonly<{ list: Ready; item: ShelfItem }>;
type Pictured = Placed & Readonly<{ cardImages: boolean }>;

function ContinueReading({ list, item, cardImages }: Pictured) {
  const { title, summary, digestTopicColor, image, cover } = shelfFace(list, item);

  return (
    <article className="shelf-lead" data-topic={digestTopicColor ?? "none"}>
      {cardImages ? (
        <ItemArt key={item.id} source={item.source} image={image} cover={cover} eager />
      ) : null}
      <div className="shelf-text">
        <h2 className="shelf-title">
          <ShelfTitle item={item} title={title} />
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
      </div>
    </article>
  );
}

function Place({
  className,
  heading,
  children,
}: Readonly<{ className: string; heading: string; children: ReactNode }>) {
  const id = useId();

  return (
    <section className={className} aria-labelledby={id}>
      <h2 id={id} className="shelf-heading">
        {heading}
      </h2>
      {children}
    </section>
  );
}

function NewItem({ list, item }: Placed) {
  const { title, digestTopicColor } = shelfFace(list, item);

  return (
    <li data-topic={digestTopicColor ?? "none"}>
      <ShelfTitle item={item} title={title} />
    </li>
  );
}

function NewToday({ list, items }: Readonly<{ list: Ready; items: Places["newToday"] }>) {
  return (
    <Place className="shelf-new" heading={SHELF_TEXT.newToday}>
      <ul role="list">
        {items.map((item) => (
          <NewItem key={item.id} list={list} item={item} />
        ))}
      </ul>
    </Place>
  );
}

function OlderItem({
  list,
  item,
  cardImages,
  alone,
  another,
}: Pictured & Readonly<{ alone: boolean; another: ShownShelf["another"] }>) {
  const { title, digestTopicColor, image, cover } = shelfFace(list, item);

  return (
    <Place className="shelf-older" heading={SHELF_TEXT.older}>
      <div className="shelf-older-row" data-topic={digestTopicColor ?? "none"}>
        {alone || !cardImages ? null : (
          <ItemArt key={item.id} source={item.source} image={image} cover={cover} eager />
        )}
        <div className="shelf-older-item" aria-live="polite">
          {alone ? null : (
            <h3>
              <ShelfTitle item={item} title={title} />
            </h3>
          )}
        </div>
        <AnotherButton another={another} />
      </div>
    </Place>
  );
}

export function Shelf({
  list,
  shelf: { reading, newToday, older },
  another,
  cardImages,
  newFirst,
}: Readonly<{
  list: Ready;
  shelf: Places;
  another: ShownShelf["another"];
  cardImages: boolean;
  newFirst: boolean;
}>) {
  const lead =
    reading === null ? null : (
      <ContinueReading key="lead" list={list} item={reading} cardImages={cardImages} />
    );
  const fresh = newToday.length === 0 ? null : <NewToday key="new" list={list} items={newToday} />;

  return (
    <section
      className="shelf"
      aria-label={SHELF_TEXT.name}
      data-lead={reading !== null || undefined}
      data-new={newToday.length > 0 || undefined}
      data-older={older !== null || undefined}
    >
      {newFirst ? [fresh, lead] : [lead, fresh]}
      {older === null ? null : (
        <OlderItem
          list={list}
          item={older}
          cardImages={cardImages}
          alone={older.id === reading?.id}
          another={another}
        />
      )}
    </section>
  );
}
