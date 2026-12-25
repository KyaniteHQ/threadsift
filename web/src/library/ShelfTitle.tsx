import { readingStateOf } from "../../../src/core/contract/item-contract.ts";
import { itemPath } from "../../../src/core/contract/item-path.ts";
import type { ShelfItem } from "../../../src/core/contract/shelf-contract.ts";
import { shortened } from "../../../src/core/contract/shortened.ts";
import { InternalLink } from "../kit/InternalLink.tsx";

const TITLE_CHARACTERS = 90;

export function ShelfTitle({ item, title }: Readonly<{ item: ShelfItem; title: string }>) {
  return (
    <InternalLink
      className={readingStateOf(item) === "read" ? "shelf-link is-read" : "shelf-link"}
      to={itemPath(item.id)}
    >
      <bdi dir="auto">{shortened(title, TITLE_CHARACTERS)}</bdi>
    </InternalLink>
  );
}
