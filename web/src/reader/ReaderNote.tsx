import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { watchFocus } from "../base/focus-watch.ts";
import type { FocusWatch } from "../base/focus-watch.ts";
import { RETRY_LABEL, USE_NEW_TEXT, noticeLine } from "../base/text.ts";
import type { NoticeKey } from "../base/text.ts";
import { useGuard } from "../base/use-form.ts";
import { useVisitor } from "../data/database-context.ts";
import { AlertRegion } from "../frame/RetryRegions.tsx";
import type { RetryOpened } from "../frame/use-list-actions.ts";
import { PlaceLink } from "../kit/PlaceLink.tsx";
import { WaitText } from "../kit/WaitText.tsx";
import { fetchNote, offersFetchRetry, offersNewText, rejectsToken } from "../paste/paste-card.ts";
import { retryTargetOf } from "../paste/use-paste.ts";
import type { SaveTarget } from "../store/api.ts";
import { needsXReader } from "./official-box.ts";
import type { CommentsSection } from "./reader-sections.ts";
import { MAKE_DIGEST } from "./reader-text.ts";

function noteTextOf(item: Readonly<Item>): string | null {
  if (rejectsToken(item) || needsXReader(item)) return null;

  return fetchNote(item);
}

export function Note({
  item,
  text,
  withRetry,
  fetchRetry = false,
  tryAgain,
}: Readonly<{
  item: Item;
  text: string;
  withRetry: boolean;
  fetchRetry?: boolean;
  tryAgain: RetryOpened;
}>) {
  const [answer, setAnswer] = useState<NoticeKey | null>(null);
  const { guard } = useGuard();

  const retry = useCallback(() => {
    guard(async () => {
      setAnswer(null);
      const target: SaveTarget | null = fetchRetry
        ? { kind: "paste", url: item.originalUrl }
        : retryTargetOf(item);
      if (target === null) return;
      const outcome = await tryAgain(target);

      setAnswer(outcome.kind === "notice" ? outcome.notice : null);
    });
  }, [guard, item, fetchRetry, tryAgain]);

  const visitor = useVisitor();
  if (visitor && item.source === "x") return null;
  if (visitor || !withRetry) return <p className="rd-note">{text}</p>;

  return (
    <div className="rd-notice">
      <p className="rd-note">{text}</p>
      <button type="button" className="btn btn-block" onClick={retry}>
        {offersNewText(item) && !fetchRetry ? USE_NEW_TEXT : RETRY_LABEL}
      </button>
      <AlertRegion text={answer === null ? null : noticeLine(answer)} retry={null} />
    </div>
  );
}

type CommentNoteProps = Readonly<
  CommentsSection & {
    item: Item;
    tryAgain: RetryOpened;
    heading: RefObject<HTMLHeadingElement | null>;
    announce: (text: string) => void;
  }
>;

function useCommentAction({
  item,
  action,
  note,
  running,
  tryAgain,
  heading,
  announce,
}: CommentNoteProps) {
  const { guard, busy } = useGuard();
  const [error, setError] = useState<NoticeKey | null>(null);
  const pressed = useRef<FocusWatch | null>(null);
  const release = useCallback(() => {
    pressed.current?.stop();
    pressed.current = null;
  }, []);
  useEffect(() => release, [release]);
  useEffect(() => {
    if (pressed.current === null || action === "digest") return;
    const unmoved = pressed.current.unmoved();
    release();
    if (unmoved) heading.current?.focus();
    if (running && note !== null) announce(note);
  }, [action, note, running, heading, announce, release]);
  const run = useCallback(() => {
    guard(async () => {
      pressed.current = watchFocus();
      setError(null);
      const outcome = await tryAgain({ kind: "digest", id: item.id, url: item.originalUrl });
      if (outcome.kind === "notice") {
        release();
        setError(outcome.notice);
      }
    });
  }, [guard, item, release, tryAgain]);
  return { error, run, busy };
}

export function CommentNote(props: CommentNoteProps) {
  const { note, action } = props;
  const visitor = useVisitor();
  const { error, run, busy } = useCommentAction(props);
  return (
    <>
      {note === null ? null : <p className="rd-note">{note}</p>}
      {visitor ? null : action === "provider" ? (
        <PlaceLink to="ai-settings" />
      ) : action === "digest" ? (
        <button
          className="btn btn-block"
          type="button"
          aria-busy={busy || undefined}
          aria-disabled={busy || undefined}
          onClick={run}
        >
          {MAKE_DIGEST}
        </button>
      ) : null}
      <AlertRegion text={error === null ? null : noticeLine(error)} retry={null} />
    </>
  );
}

export function HeadNote({ item, tryAgain }: Readonly<{ item: Item; tryAgain: RetryOpened }>) {
  const text = noteTextOf(item);

  return (
    <>
      {item.wait === null ? null : (
        <p className="rd-note">
          <WaitText wait={item.wait} />
        </p>
      )}
      {text === null ? null : (
        <Note
          item={item}
          text={text}
          withRetry={item.status === "failed" || offersFetchRetry(item) || offersNewText(item)}
          fetchRetry={!offersNewText(item)}
          tryAgain={tryAgain}
        />
      )}
    </>
  );
}
