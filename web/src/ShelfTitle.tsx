import { readingStateOf } from "../../src/core/contract/item-contract.ts";
import { itemPath } from "../../src/core/contract/item-path.ts";
import type { ShelfItem } from "../../src/core/contract/shelf-contract.ts";
import { shelfTexts } from "./drawn-shelf.ts";
import { InternalLink } from "./InternalLink.tsx";
import { ItemArt } from "./ItemArt.tsx";
import { knownRow } from "./list-state.ts";
import type { Ready } from "./list-state.ts";
import { shortened } from "./shortened.ts";
import { topicHue } from "./tag-hue.ts";

const TITLE_CHARACTERS = 90;

type Placed = Readonly<{ list: Ready; item: ShelfItem }>;

export function shelfHue(list: Ready, { id }: ShelfItem): number | "none" {
  return topicHue(knownRow(list, id)?.digestTopicKey ?? null);
}

export function ShelfTitle({ list, item }: Placed) {
  return (
    <InternalLink
      className={readingStateOf(item) === "read" ? "shelf-link is-read" : "shelf-link"}
      to={itemPath(item.id)}
    >
      <bdi dir="auto">{shortened(shelfTexts(list, item).title, TITLE_CHARACTERS)}</bdi>
    </InternalLink>
  );
}

export function ShelfArt({ list, item }: Placed) {
  const known = knownRow(list, item.id);

  return known === undefined ? null : <ItemArt key={known.id} item={known} eager />;
}
