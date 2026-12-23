import { readingStateOf } from "../../src/core/contract/item-contract.ts";
import { itemPath } from "../../src/core/contract/item-path.ts";
import type { ShelfItem } from "../../src/core/contract/shelf-contract.ts";
import { shelfTexts } from "./drawn-shelf.ts";
import { InternalLink } from "./InternalLink.tsx";
import type { Ready } from "./list-state.ts";

export function ShelfTitle({ list, item }: Readonly<{ list: Ready; item: ShelfItem }>) {
  return (
    <InternalLink
      className={readingStateOf(item) === "read" ? "shelf-link is-read" : "shelf-link"}
      to={itemPath(item.id)}
    >
      <bdi dir="auto">{shelfTexts(list, item).title}</bdi>
    </InternalLink>
  );
}
