import { ARTICLE_KIND } from "../../../src/core/contract/item-contract.ts";
import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { statusIdOf } from "../../../src/core/contract/links.ts";
import { postMarkdown } from "../../../src/core/contract/pasted-text-contract.ts";
import { SECTION_TITLES } from "../../../src/core/contract/reader-text.ts";
import { POST_KEY } from "./highlight-target.ts";
import type { ReportHeadings } from "./post-headings.ts";
import { PostTextView } from "./post-text-module.tsx";
import { useStartFirst } from "./use-start-first.ts";
import { XPostByline } from "./XPostByline.tsx";

export function OriginalPost({
  item,
  detail,
  id,
  text,
  onHeadings,
}: Readonly<{
  item: Item;
  detail: ItemDetail;
  id: string;
  text: string;
  onHeadings: ReportHeadings | null;
}>) {
  const { shown, isWhole } = useStartFirst(postMarkdown(item.source, text));

  return (
    <section id={id} className="rd-orig" aria-busy={!isWhole || undefined}>
      <h2 className="rd-h" tabIndex={-1}>
        {SECTION_TITLES[item.kind]}
      </h2>
      {item.kind === "x-post" ? (
        <XPostByline
          author={item.author}
          statusId={statusIdOf(item.normalizedUrl)}
          text={text}
          postedAt={detail.postedAt}
        />
      ) : null}
      <PostTextView
        text={shown}
        pasted={item.source === "reddit"}
        targetKey={POST_KEY}
        language={item.postLanguage}
        itemId={item.id}
        images={detail.images}
        headPicture={item.kind === ARTICLE_KIND ? (item.image?.url ?? null) : null}
        onHeadings={onHeadings}
      />
    </section>
  );
}
