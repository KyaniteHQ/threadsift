import { memo, useCallback, useEffect, useId, useRef, useState } from "react";
import type { RefObject, SyntheticEvent } from "react";

import type { Settings } from "../../design/system/settings-table.ts";
import { itemPath } from "../../src/core/contract/item-path.ts";
import type { ListItem } from "../../src/core/contract/item-wire.ts";
import { shownUrl } from "../../src/core/contract/link-place.ts";
import { ItemCover } from "./ItemCover.tsx";
import { KeptStrip, RowBars, RowDigest } from "./ItemRowLines.tsx";
import { Status, linkName, rowIds } from "./ItemRowParts.tsx";
import type { RowIds } from "./ItemRowParts.tsx";
import { ReadDot } from "./ReadDot.tsx";
import { revealInPane } from "./reveal.ts";
import { useInternalLink } from "./routing.ts";
import { SharedTitle } from "./SharedItem.tsx";

function rowClasses(item: Readonly<ListItem>, isOpen: boolean): string {
  return [
    "it",
    ...(item.readState === "unread" ? ["unread"] : []),
    ...(isOpen ? ["open"] : []),
    ...(item.title === null ? ["it-link-only"] : []),
    ...(item.status === "processing" ? ["it-proc"] : []),
  ].join(" ");
}

function shownImage(
  item: Readonly<ListItem>,
  wanted: boolean,
  broken: string | null,
): ListItem["image"] {
  const { image } = item;

  return wanted && image !== null && image.url !== broken ? image : null;
}

const SMALL_PICTURE_LONG_SIDE = 600;

function CardImage({
  image,
  eager,
  broke,
}: Readonly<{
  image: NonNullable<ListItem["image"]>;
  eager: boolean;
  broke: (url: string) => void;
}>) {
  const [fit, setFit] = useState<"whole" | "crop" | null>(null);
  const measure = useCallback(
    (
      node: Readonly<Pick<HTMLImageElement, "complete" | "naturalWidth" | "naturalHeight">> | null,
    ) => {
      if (node !== null && node.complete && node.naturalWidth > 0) {
        const longSide = Math.max(node.naturalWidth, node.naturalHeight);
        setFit(longSide <= SMALL_PICTURE_LONG_SIDE ? "whole" : "crop");
      }
    },
    [],
  );
  const loaded = useCallback(
    ({ currentTarget }: SyntheticEvent<HTMLImageElement>) => {
      measure(currentTarget);
    },
    [measure],
  );
  const fail = useCallback(() => {
    broke(image.url);
  }, [broke, image.url]);

  return (
    <div className="it-media">
      <img
        className="pic"
        ref={measure}
        data-fit={fit ?? "pending"}
        onLoad={loaded}
        src={image.url}
        alt={image.alt}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        onError={fail}
      />
    </div>
  );
}

export type Attention = Readonly<{ id: number; focus: boolean }> | null;

function useAttention(
  row: RefObject<HTMLElement | null>,
  link: RefObject<HTMLAnchorElement | null>,
  attention: Attention,
  attended: () => void,
) {
  useEffect(() => {
    const element = row.current;

    if (attention !== null && element !== null) {
      const reveal = (): void => {
        revealInPane(element);
      };

      reveal();

      if (attention.focus) {
        link.current?.focus({ preventScroll: true });
      }

      void document.fonts.ready.then(reveal);
      attended();
    }
  }, [attended, attention, link, row]);
}

function RowTitle({
  item,
  ids,
  link,
  isOpen,
  open,
}: Readonly<{
  item: ListItem;
  ids: RowIds;
  link: RefObject<HTMLAnchorElement | null>;
  isOpen: boolean;
  open: (id: number) => void;
}>) {
  const choose = useInternalLink(
    useCallback(() => {
      open(item.id);
    }, [item.id, open]),
  );

  const title = item.digestTitle ?? item.title;

  return (
    <div className="it-heading">
      <SharedTitle>
        <h2 dir="auto" id={ids.title} className="it-title" aria-labelledby={ids.title}>
          <a
            ref={link}
            id={ids.open}
            className="it-open"
            aria-labelledby={linkName(ids)}
            href={itemPath(item.id)}
            aria-current={isOpen ? "true" : undefined}
            onClick={choose}
          >
            {title ?? shownUrl(item.normalizedUrl)}
          </a>
        </h2>
      </SharedTitle>
      {item.highlightLine !== null && (
        <p className="it-highlight" dir="auto">
          {item.highlightLine}
        </p>
      )}
    </div>
  );
}

export const ItemRow = memo(function ItemRow({
  item,
  now,
  cardImages,
  layout,
  eager,
  isOpen,
  attention,
  attended,
  tryAgain,
  open,
  toggleRead,
}: Readonly<{
  item: ListItem;
  now: number;
  layout: Settings["layout"];
  cardImages: boolean;
  eager: boolean;
  isOpen: boolean;
  attention: Attention;
  attended: () => void;
  tryAgain: (item: ListItem) => void;
  open: (id: number) => void;
  toggleRead: (item: ListItem) => void;
}>) {
  const row = useRef<HTMLElement>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const ids = rowIds(useId());
  const [broken, setBroken] = useState<string | null>(null);
  const image = shownImage(item, cardImages, broken);
  useAttention(row, link, attention, attended);

  return (
    <article ref={row} className={rowClasses(item, isOpen)} data-key={item.id}>
      <RowBars item={item} />
      <div className="it-strip">
        <ReadDot item={item} ids={ids} toggleRead={toggleRead} />
        <KeptStrip item={item} id={ids.meta} />
      </div>
      <RowTitle item={item} ids={ids} link={link} isOpen={isOpen} open={open} />
      <RowDigest item={item} showSummary={layout === "grid" && !cardImages} />
      {image === null ? (
        cardImages && <ItemCover item={item} layout={layout} />
      ) : (
        <CardImage key={image.url} image={image} eager={eager} broke={setBroken} />
      )}
      <Status item={item} now={now} ids={ids} tryAgain={tryAgain} />
    </article>
  );
});
