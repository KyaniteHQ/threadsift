import { memo, useCallback, useId, useRef } from "react";
import type { ReactNode } from "react";

import { itemPath } from "../../../src/core/contract/item-path.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { settingPath } from "../base/address.ts";
import { useInternalLink } from "../base/routing.ts";
import { RETRY_LABEL, TOKEN_REFUSED, processingTitle } from "../base/text.ts";
import { OwnerOnly } from "../data/database-context.ts";
import { itemNameOf } from "../data/item-text.ts";
import { Dot } from "../frame/Dot.tsx";
import { SourceMark } from "../frame/SourceMark.tsx";
import { TEXT_BUTTON_CLASS } from "../kit/button-class.ts";
import { Icon } from "../kit/Icon.tsx";
import { InternalLink } from "../kit/InternalLink.tsx";
import { useFailedPicture } from "../kit/use-failed-picture.ts";
import { WaitText } from "../kit/WaitText.tsx";
import { itemNotice, rejectsToken } from "../paste/item-notice.ts";
import { whoOf } from "../store/item-who.ts";
import { useAttention } from "../store/use-attention.ts";
import type { Attention } from "../store/use-attention.ts";
import { Marked } from "./Marked.tsx";
import { NAME_CLASS, PICTURE_CLASS, ROW_CLASS, TITLE_CLASS } from "./row-class.ts";
import type { Weight } from "./row-class.ts";
import { RowMatch } from "./RowMatch.tsx";

const ABOVE_LINK_CLASS = `${TEXT_BUTTON_CLASS} relative`;

const NO_WORDS: ReadonlyArray<string> = [];

function Picture({
  image,
  weight,
  eager,
}: Readonly<{ image: NonNullable<Item["image"]>; weight: Weight; eager: boolean }>) {
  const { failed, fail } = useFailedPicture();

  return failed ? null : (
    <img
      className={PICTURE_CLASS[weight]}
      src={image.url}
      alt={image.alt}
      width={400}
      height={250}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      onError={fail}
    />
  );
}

function Meta({ item, id }: Readonly<{ item: Item; id: string }>) {
  return (
    <p id={id} className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-meta text-muted">
      <span className="inline-flex min-w-0 items-center gap-2">
        <SourceMark source={item.source} />
        <bdi className="min-w-0 wrap-anywhere">{whoOf(item)}</bdi>
      </span>
      {item.digestTopic === null ? null : (
        <span className="inline-flex min-w-0 items-center">
          <Dot className="me-(--dot-gap)" />
          <bdi className="min-w-0 wrap-anywhere">{item.digestTopic}</bdi>
        </span>
      )}
    </p>
  );
}

function StatusLine({ children }: Readonly<{ children: ReactNode }>) {
  return <p className="flex flex-wrap items-center gap-x-5 text-meta">{children}</p>;
}

function Working({ item }: Readonly<{ item: Item }>) {
  if (item.wait !== null) {
    return (
      <StatusLine>
        <WaitText wait={item.wait} />
      </StatusLine>
    );
  }

  return item.status === "processing" ? (
    <StatusLine>
      <span className="inline-flex items-center gap-2">
        <Icon name="spin" className="size-4 animate-spin" />
        {processingTitle(item)}
      </span>
    </StatusLine>
  ) : null;
}

function Retry({
  item,
  titleId,
  tryAgain,
}: Readonly<{ item: Item; titleId: string; tryAgain: (item: Item) => void }>) {
  const id = useId();

  const retry = useCallback(() => {
    tryAgain(item);
  }, [item, tryAgain]);

  return (
    <button
      type="button"
      id={id}
      className={ABOVE_LINK_CLASS}
      aria-labelledby={`${id} ${titleId}`}
      onClick={retry}
    >
      {RETRY_LABEL}
    </button>
  );
}

function Trouble(props: Parameters<typeof Retry>[0]) {
  const { item } = props;

  if (rejectsToken(item)) {
    return (
      <OwnerOnly>
        <StatusLine>
          {TOKEN_REFUSED.message}
          <InternalLink className={ABOVE_LINK_CLASS} to={settingPath("github")}>
            {TOKEN_REFUSED.link}
          </InternalLink>
        </StatusLine>
      </OwnerOnly>
    );
  }

  const failed = item.retry !== null || (item.xNote !== null && item.status !== "processing");

  return failed ? (
    <OwnerOnly>
      <StatusLine>
        {itemNotice(item)}
        {item.retry === null ? null : <Retry {...props} />}
      </StatusLine>
    </OwnerOnly>
  ) : null;
}

export interface RowProps {
  readonly cardImages: boolean;
  readonly attention: Attention;
  readonly attended: () => void;
  readonly tryAgain: (item: Item) => void;
  readonly open: (id: number) => void;
}

export const ItemRow = memo(function ItemRow({
  item,
  words,
  eager,
  cardImages,
  attention,
  attended,
  tryAgain,
  open,
}: Readonly<RowProps & { item: Item; words: ReadonlyArray<string> | null; eager: boolean }>) {
  const row = useRef<HTMLLIElement>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const id = useId();
  const weight =
    words !== null || item.opened || (item.status === "processing" && item.shownTitle === null)
      ? "quiet"
      : "strong";

  useAttention(row, link, attention, attended);

  const follow = useInternalLink(
    useCallback(() => {
      open(item.id);
    }, [item.id, open]),
  );

  return (
    <li
      ref={row}
      className={ROW_CLASS[weight]}
      data-key={item.id}
      data-topic={item.digestTopicColor ?? "none"}
    >
      <div className="min-w-0 flex-1">
        <h3 dir="auto" id={`${id}-title`} className={TITLE_CLASS[weight]}>
          <a
            ref={link}
            className="group no-underline after:absolute after:inset-0"
            aria-describedby={`${id}-meta`}
            href={itemPath(item.id)}
            onClick={follow}
          >
            <span className={NAME_CLASS[weight]}>
              <Marked text={itemNameOf(item)} words={words ?? NO_WORDS} />
            </span>
          </a>
        </h3>
        {words === null ? null : <RowMatch item={item} words={words} />}
        <Meta item={item} id={`${id}-meta`} />
        <Working item={item} />
        <Trouble item={item} titleId={`${id}-title`} tryAgain={tryAgain} />
      </div>
      {cardImages && item.image !== null ? (
        <Picture key={item.image.url} image={item.image} weight={weight} eager={eager} />
      ) : null}
    </li>
  );
});
