import { useCallback } from "react";

import type { ItemSort } from "../../src/core/contract/item-contract.ts";
import type { ListItem } from "../../src/core/contract/item-wire.ts";
import { OwnerOnly } from "./database-context.ts";
import { Icon } from "./Icon.tsx";
import { InternalLink } from "./InternalLink.tsx";
import { Byline, ReadingValue, showsPendingLine, showsSkeleton } from "./ItemRowLines.tsx";
import { itemNotice, rejectsToken } from "./paste-card.ts";
import { SETTINGS_PATH } from "./routing.ts";
import { failureTitleOf, processingTitle, RETRY_LABEL, TOKEN_REFUSED } from "./text.ts";
import { WaitText } from "./WaitText.tsx";

export type RowIds = Readonly<{
  title: string;
  meta: string;
  byline: string;
  open: string;
  retry: string;
}>;

export function rowIds(base: string): RowIds {
  return {
    title: `${base}-title`,
    meta: `${base}-meta`,
    byline: `${base}-byline`,
    open: `${base}-open`,
    retry: `${base}-retry`,
  };
}

export function controlName(own: string, ids: RowIds): string {
  return [own, ids.title, ids.meta, ids.byline].join(" ");
}

export function linkName(ids: RowIds): string {
  return [ids.open, ids.meta, ids.byline].join(" ");
}

function Failed({
  item,
  ids,
  tryAgain,
}: Readonly<{
  item: ListItem;
  ids: RowIds;
  tryAgain: (item: ListItem) => void;
}>) {
  const retry = useCallback(() => {
    tryAgain(item);
  }, [item, tryAgain]);

  return (
    <div className="it-fail">
      <p>
        <Icon name="warn" className="ic ic-s tone-warn" />
        {itemNotice(item)}
      </p>
      {item.retry === null ? null : (
        <OwnerOnly>
          <button
            type="button"
            id={ids.retry}
            className="btn"
            aria-labelledby={controlName(ids.retry, ids)}
            onClick={retry}
          >
            {RETRY_LABEL}
          </button>
        </OwnerOnly>
      )}
    </div>
  );
}

function TokenRefused() {
  return (
    <div className="it-fail">
      <p>
        <Icon name="warn" className="ic ic-s tone-warn" />
        {TOKEN_REFUSED.message}
      </p>
      <OwnerOnly>
        <InternalLink className="btn" to={SETTINGS_PATH}>
          {TOKEN_REFUSED.link}
        </InternalLink>
      </OwnerOnly>
    </div>
  );
}

function Waiting({ wait }: Readonly<{ wait: NonNullable<ListItem["wait"]> }>) {
  return (
    <div className="it-fail">
      <p>
        <Icon name="refresh" className="ic ic-s tone-acc" />
        <WaitText wait={wait} />
      </p>
    </div>
  );
}

function Pending({ item }: Readonly<{ item: ListItem }>) {
  return (
    <div className="it-fail it-pending" aria-hidden="true">
      <p>
        <span>
          <Icon name="spin" className="ic ic-s proc-ic spin" />
          {processingTitle(item)}
        </span>
        <span>
          <Icon name="warn" className="ic ic-s" />
          {failureTitleOf({ reason: "network", xNote: null })}
        </span>
      </p>
      <OwnerOnly>
        <span className="btn">{RETRY_LABEL}</span>
      </OwnerOnly>
    </div>
  );
}

function Sweep() {
  return (
    <div className="skel" aria-hidden="true">
      <i />
    </div>
  );
}

function StatusLines({
  item,
  sort,
  now,
  ids,
  tryAgain,
}: Readonly<{
  item: ListItem;
  sort: ItemSort;
  now: number;
  ids: RowIds;
  tryAgain: (item: ListItem) => void;
}>) {
  const byline = <Byline item={item} sort={sort} now={now} id={ids.byline} />;

  if (showsSkeleton(item)) {
    return (
      <>
        <div className="it-end">
          {byline}
          {showsPendingLine(item) ? <Pending item={item} /> : null}
        </div>
        <Sweep />
      </>
    );
  }

  return (
    <>
      <div className="it-end">
        {byline}
        {rejectsToken(item) ? (
          <OwnerOnly>
            <TokenRefused />
          </OwnerOnly>
        ) : null}
        {item.wait === null ? null : <Waiting wait={item.wait} />}
        {item.retry === null &&
        (item.xNote === null || item.status === "processing") ? null : item.source === "x" ? (
          <OwnerOnly>
            <Failed item={item} ids={ids} tryAgain={tryAgain} />
          </OwnerOnly>
        ) : (
          <Failed item={item} ids={ids} tryAgain={tryAgain} />
        )}
      </div>
      {item.status === "processing" ? <Sweep /> : null}
    </>
  );
}

export function Status(
  props: Readonly<{
    item: ListItem;
    sort: ItemSort;
    now: number;
    ids: RowIds;
    tryAgain: (item: ListItem) => void;
  }>,
) {
  return (
    <>
      <StatusLines {...props} />
      <ReadingValue item={props.item} />
    </>
  );
}
