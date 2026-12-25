import { useId } from "react";
import type { ReactNode } from "react";

import { itemPath } from "../../../src/core/contract/item-path.ts";
import type { Shelf as Places, ShelfItem } from "../../../src/core/contract/shelf-contract.ts";
import { ItemArt } from "../frame/ItemArt.tsx";
import { InternalLink } from "../kit/InternalLink.tsx";
import { shelfFace } from "../store/drawn-shelf.ts";
import type { Ready } from "../store/list-state.ts";
import type { ShownShelf } from "../store/shelf.ts";
import { AnotherButton } from "./AnotherButton.tsx";
import { ReadingBar, ReadingValue } from "./ItemRowLines.tsx";
import { SHELF_TEXT } from "./shelf-text.ts";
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
}: Readonly<{
  list: Ready;
  shelf: Places;
  another: ShownShelf["another"];
  cardImages: boolean;
}>) {
  return (
    <section
      className="shelf"
      aria-label={SHELF_TEXT.name}
      data-lead={reading !== null || undefined}
      data-new={newToday.length > 0 || undefined}
      data-older={older !== null || undefined}
    >
      {reading === null ? null : (
        <ContinueReading list={list} item={reading} cardImages={cardImages} />
      )}
      {newToday.length === 0 ? null : <NewToday list={list} items={newToday} />}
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
