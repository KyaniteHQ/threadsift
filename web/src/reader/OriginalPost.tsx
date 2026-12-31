import { ARTICLE_KIND } from "../../../src/core/contract/item-contract.ts";
import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { statusIdOf } from "../../../src/core/contract/links.ts";
import { postMarkdown } from "../../../src/core/contract/pasted-text-contract.ts";
import { POST_KEY } from "./highlight-target.ts";
import { PostTextView } from "./post-text-module.tsx";
import { XPostByline } from "./XPostByline.tsx";

export function OriginalPost({
  item,
  detail,
  text,
}: Readonly<{ item: Item; detail: ItemDetail; text: string }>) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      {item.kind === "x-post" ? (
        <XPostByline
          author={item.author}
          statusId={statusIdOf(item.normalizedUrl)}
          text={text}
          postedAt={detail.postedAt}
        />
      ) : null}
      <PostTextView
        text={postMarkdown(item.source, text)}
        pasted={item.source === "reddit"}
        targetKey={POST_KEY}
        itemId={item.id}
        images={detail.images}
        headPicture={item.kind === ARTICLE_KIND ? (item.image?.url ?? null) : null}
      />
    </div>
  );
}
