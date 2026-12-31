import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { settingPath } from "../base/address.ts";
import { watchFocus } from "../base/focus-watch.ts";
import type { FocusWatch } from "../base/focus-watch.ts";
import { AI_SETTINGS_LINK, noticeLine } from "../base/text.ts";
import type { NoticeKey } from "../base/text.ts";
import { useGuard } from "../base/use-form.ts";
import { useVisitor } from "../data/database-context.ts";
import type { RetryOpened } from "../frame/use-list-actions.ts";
import { AssertiveNote } from "../kit/Alert.tsx";
import { PLAIN_BUTTON_CLASS, TEXT_BUTTON_CLASS } from "../kit/button-class.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import type { CommentsSection } from "./comments-section.ts";
import { NOTE_CLASS, PROBLEM_CLASS } from "./reader-class.ts";
import { MAKE_DIGEST } from "./reader-text.ts";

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
      {note === null ? null : <p className={NOTE_CLASS}>{note}</p>}
      {visitor ? null : action === "provider" ? (
        <InternalLink className={TEXT_BUTTON_CLASS} to={settingPath("ai")}>
          {AI_SETTINGS_LINK}
        </InternalLink>
      ) : action === "digest" ? (
        <button
          className={`${PLAIN_BUTTON_CLASS} mt-3`}
          type="button"
          aria-busy={busy || undefined}
          aria-disabled={busy || undefined}
          onClick={run}
        >
          {MAKE_DIGEST}
        </button>
      ) : null}
      <AssertiveNote className={PROBLEM_CLASS}>
        {error === null ? null : noticeLine(error)}
      </AssertiveNote>
    </>
  );
}
