import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { settingPath } from "../base/address.ts";
import {
  DIGEST_FAILURE_CAUSES,
  RETRY_LABEL,
  TOKEN_REFUSED,
  digestFailureText,
  noticeLine,
  processingTitle,
} from "../base/text.ts";
import type { NoticeKey } from "../base/text.ts";
import { useGuard } from "../base/use-form.ts";
import { useVisitor } from "../data/database-context.ts";
import { NOTICE_LINE_CLASS } from "../frame/layout-class.ts";
import { TroubleLine } from "../frame/TroubleLine.tsx";
import type { RetryOpened } from "../frame/use-list-actions.ts";
import { TEXT_BUTTON_CLASS } from "../kit/button-class.ts";
import { Icon } from "../kit/Icon.tsx";
import { InternalLink } from "../kit/InternalLink.tsx";
import { WaitText } from "../kit/WaitText.tsx";
import { fetchNote, offersFetchRetry, rejectsToken } from "../paste/item-notice.ts";
import { retryTargetOf } from "../paste/use-paste.ts";
import type { SaveTarget } from "../store/api.ts";
import type { Copy, DetailState } from "./detail-state.ts";
import { needsXReader } from "./official-box.ts";
import { READER_NOTICE_CLASS } from "./reader-class.ts";
import { READER_FAILED, READER_STALE } from "./reader-text.ts";

function Line({ text, children }: Readonly<{ text: string; children?: ReactNode }>) {
  return (
    <div className={NOTICE_LINE_CLASS}>
      <p className="text-body">{text}</p>
      {children}
    </div>
  );
}

function Retry({ target, tryAgain }: Readonly<{ target: SaveTarget; tryAgain: RetryOpened }>) {
  const [answer, setAnswer] = useState<NoticeKey | null>(null);
  const { guard, busy } = useGuard();

  const retry = useCallback(() => {
    guard(async () => {
      setAnswer(null);

      const outcome = await tryAgain(target);

      setAnswer(outcome.kind === "notice" ? outcome.notice : null);
    });
  }, [guard, target, tryAgain]);

  return (
    <>
      <button
        type="button"
        className={TEXT_BUTTON_CLASS}
        aria-disabled={busy || undefined}
        onClick={retry}
      >
        {RETRY_LABEL}
      </button>
      {answer === null ? null : (
        <p role="alert" className="basis-full pt-1 text-meta text-warn">
          {noticeLine(answer)}
        </p>
      )}
    </>
  );
}

function Working({ item }: Readonly<{ item: Item }>) {
  if (item.wait !== null) {
    return (
      <p className="text-body">
        <WaitText wait={item.wait} />
      </p>
    );
  }

  return item.status === "processing" ? (
    <div className="flex items-center gap-3">
      <Icon name="spin" className="size-5 animate-spin" />
      <p className="text-body">{processingTitle(item)}</p>
    </div>
  ) : null;
}

function fetchTrouble(item: Readonly<Item>): string | null {
  return rejectsToken(item) || needsXReader(item) ? null : fetchNote(item);
}

function digestTrouble(item: Readonly<Item>): string | null {
  if (item.digestOutcome !== "failed") return null;

  const { digestFailure } = item;

  return `${digestFailureText(digestFailure, item.digestTitle !== null)}. ${DIGEST_FAILURE_CAUSES[digestFailure]}`;
}

function Troubles({ item, tryAgain }: Readonly<{ item: Item; tryAgain: RetryOpened }>) {
  const visitor = useVisitor();
  const { originalUrl } = item;
  const link = useMemo(() => ({ kind: "paste", url: originalUrl }) as const, [originalUrl]);
  const unread = fetchTrouble(item);
  const undigested = digestTrouble(item);
  const rereads = item.status === "failed" || offersFetchRetry(item);
  const again = item.status === "ready" ? retryTargetOf(item) : null;

  if (visitor && item.source === "x") return null;

  return (
    <>
      {unread === null ? null : (
        <Line text={unread}>
          {visitor || !rereads ? null : <Retry target={link} tryAgain={tryAgain} />}
        </Line>
      )}
      {visitor || !rejectsToken(item) ? null : (
        <Line text={TOKEN_REFUSED.message}>
          <InternalLink className={TEXT_BUTTON_CLASS} to={settingPath("github")}>
            {TOKEN_REFUSED.link}
          </InternalLink>
        </Line>
      )}
      {undigested === null ? null : (
        <Line text={undigested}>
          {visitor || again === null ? null : <Retry target={again} tryAgain={tryAgain} />}
        </Line>
      )}
    </>
  );
}

function useFailedRereadNotice(copy: Copy | null, announce: (text: string) => void): void {
  const was = useRef(copy);

  useEffect(() => {
    if (was.current === "rereading" && copy === "earlier") announce(READER_STALE);

    was.current = copy;
  }, [announce, copy]);
}

export function ReaderNotices({
  item,
  state,
  retry,
  announce,
  tryAgain,
}: Readonly<{
  item: Item;
  state: DetailState;
  retry: () => void;
  announce: (text: string) => void;
  tryAgain: RetryOpened;
}>) {
  const copy = state.status === "ready" ? state.copy : null;

  useFailedRereadNotice(copy, announce);

  return (
    <div className={READER_NOTICE_CLASS}>
      {state.status === "failed" ? <TroubleLine text={READER_FAILED} retry={retry} /> : null}
      {copy === "earlier" || copy === "rereading" ? (
        <TroubleLine text={READER_STALE} busy={copy === "rereading"} retry={retry} />
      ) : null}
      <Working item={item} />
      <Troubles item={item} tryAgain={tryAgain} />
    </div>
  );
}
