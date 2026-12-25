import { useCallback } from "react";
import type { ReactNode } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { settingPath } from "../base/address.ts";
import { processingTitle, RETRY_LABEL, TOKEN_REFUSED } from "../base/text.ts";
import { OwnerOnly } from "../data/database-context.ts";
import { Icon } from "../kit/Icon.tsx";
import { InternalLink } from "../kit/InternalLink.tsx";
import { WaitText } from "../kit/WaitText.tsx";
import { itemNotice, rejectsToken } from "../paste/paste-card.ts";

const ICON_CLASS = {
  warn: "ic ic-s tone-warn",
  refresh: "ic ic-s",
  spin: "ic ic-s spin",
} as const;

export type RowIds = Readonly<Record<"title" | "meta" | "open" | "retry" | "dot", string>>;

export function rowIds(base: string): RowIds {
  return {
    title: `${base}-title`,
    meta: `${base}-meta`,
    open: `${base}-open`,
    retry: `${base}-retry`,
    dot: `${base}-dot`,
  };
}

function NoteText({
  icon,
  children,
}: Readonly<{ icon: "warn" | "refresh" | "spin"; children: ReactNode }>) {
  return (
    <p>
      <Icon name={icon} className={ICON_CLASS[icon]} />
      <span>{children}</span>
    </p>
  );
}

function Retry({
  item,
  ids,
  tryAgain,
}: Readonly<{ item: Item; ids: RowIds; tryAgain: (item: Item) => void }>) {
  const retry = useCallback(() => {
    tryAgain(item);
  }, [item, tryAgain]);

  return (
    <button
      type="button"
      id={ids.retry}
      className="btn btn-quiet"
      aria-labelledby={`${ids.retry} ${ids.title} ${ids.meta}`}
      onClick={retry}
    >
      {RETRY_LABEL}
    </button>
  );
}

function Failed({
  item,
  ids,
  tryAgain,
}: Readonly<{ item: Item; ids: RowIds; tryAgain: (item: Item) => void }>) {
  return (
    <div className="it-note">
      <NoteText icon="warn">{itemNotice(item)}</NoteText>
      {item.retry === null ? null : (
        <OwnerOnly>
          <Retry item={item} ids={ids} tryAgain={tryAgain} />
        </OwnerOnly>
      )}
    </div>
  );
}

function TokenRefused() {
  return (
    <div className="it-note">
      <NoteText icon="warn">{TOKEN_REFUSED.message}</NoteText>
      <InternalLink className="btn btn-quiet" to={settingPath("github")}>
        {TOKEN_REFUSED.link}
      </InternalLink>
    </div>
  );
}

function Working({ item }: Readonly<{ item: Item }>) {
  if (item.wait !== null) {
    return (
      <div className="it-note">
        <NoteText icon="refresh">
          <WaitText wait={item.wait} />
        </NoteText>
      </div>
    );
  }

  return item.status === "processing" ? (
    <div className="it-note">
      <NoteText icon="spin">{processingTitle(item)}</NoteText>
    </div>
  ) : null;
}

function hasFailure(item: Readonly<Item>): boolean {
  return item.retry !== null || (item.xNote !== null && item.status !== "processing");
}

export function Status({
  item,
  ids,
  tryAgain,
}: Readonly<{ item: Item; ids: RowIds; tryAgain: (item: Item) => void }>) {
  const failed = hasFailure(item) ? <Failed item={item} ids={ids} tryAgain={tryAgain} /> : null;

  return (
    <>
      {rejectsToken(item) ? (
        <OwnerOnly>
          <TokenRefused />
        </OwnerOnly>
      ) : null}
      <Working item={item} />
      {item.source === "x" ? <OwnerOnly>{failed}</OwnerOnly> : failed}
    </>
  );
}
