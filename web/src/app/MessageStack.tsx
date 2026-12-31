import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

import { MESSAGES, act, partsOf } from "../base/messages.ts";
import type { ShownMessage } from "../base/messages.ts";
import { CLOSE_LABEL, MESSAGES_LABEL } from "../base/text.ts";
import { useEscapeDismissal } from "../base/use-escape-dismissal.ts";
import { Icon } from "../kit/Icon.tsx";
import { escapeMessage, escapeNewest } from "./message-escape.ts";
import { useRevealed } from "./use-revealed.ts";

const ACTION_CLASS =
  "min-h-11 shrink-0 text-meta font-ctl underline underline-offset-4 focus-visible:-outline-offset-2 focus-visible:outline-bg";

function MessageText({ message }: Readonly<{ message: ShownMessage }>) {
  const { before, title, after } = partsOf(message);

  return (
    <p className="line-clamp-3 min-w-0 flex-1 py-3 text-meta">
      {before}
      {title === null ? null : (
        <bdi dir="auto" className="wrap-anywhere">
          {title}
        </bdi>
      )}
      {after}
    </p>
  );
}

function MessageCard({ message }: Readonly<{ message: ShownMessage }>) {
  const { key, action, opened } = message;
  const card = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    MESSAGES.close(key);
  }, [key]);

  useRevealed(card, opened);

  const press = useCallback(() => {
    act(message);
  }, [message]);

  useEscapeDismissal(
    () => card.current?.contains(document.activeElement) === true,
    () => {
      escapeMessage(message);
    },
  );

  return (
    <div
      ref={card}
      className="pointer-events-auto flex w-full max-w-form items-center gap-4 rounded-panel bg-text ps-5 pe-2 text-bg shadow-float forced-colors:border"
    >
      <MessageText message={message} />
      {action === undefined ? null : (
        <button type="button" className={ACTION_CLASS} onClick={press}>
          {action.label}
        </button>
      )}
      {action?.onEscape === true ? null : (
        <button
          type="button"
          className="grid size-11 shrink-0 place-items-center focus-visible:-outline-offset-2 focus-visible:outline-bg"
          aria-label={CLOSE_LABEL}
          onClick={close}
        >
          <Icon name="close" />
        </button>
      )}
    </div>
  );
}

export function MessageStack() {
  const shown = useSyncExternalStore(MESSAGES.subscribe, MESSAGES.shown);

  useEffect(() => {
    window.addEventListener("keydown", escapeNewest);

    return () => {
      window.removeEventListener("keydown", escapeNewest);
    };
  }, []);

  return (
    <section
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 grid max-h-full justify-items-center gap-2 overflow-y-auto px-5 not-empty:pt-4 not-empty:pb-5"
      aria-label={MESSAGES_LABEL}
      aria-live="polite"
    >
      {shown.map((message) => (
        <MessageCard key={message.key} message={message} />
      ))}
    </section>
  );
}
