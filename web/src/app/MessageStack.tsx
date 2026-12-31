import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { UNKNOWN_LANGUAGE } from "../base/language.ts";
import { MESSAGES, act, partsOf } from "../base/messages.ts";
import type { ShownMessage } from "../base/messages.ts";
import { CLOSE_LABEL, MESSAGES_LABEL } from "../base/text.ts";
import { useTopmostModal } from "../base/topmost-modal.ts";
import { useEscapeDismissal } from "../base/use-escape-dismissal.ts";
import { Icon } from "../kit/Icon.tsx";
import { QUIET_BUTTON } from "../kit/SwapButton.tsx";
import { escapeMessage, escapeNewest } from "./message-escape.ts";
import { useRevealed } from "./use-revealed.ts";

function MessageText({ message }: Readonly<{ message: ShownMessage }>) {
  const { before, title, after } = partsOf(message);

  return (
    <p>
      {before}
      {title === null ? null : (
        <bdi dir="auto" lang={UNKNOWN_LANGUAGE} className="msg-title">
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
    <div ref={card} className="msg">
      <MessageText message={message} />
      {action === undefined ? null : (
        <button type="button" className={QUIET_BUTTON} onClick={press}>
          {action.label}
        </button>
      )}
      {action?.onEscape === true ? null : (
        <button
          type="button"
          className="btn btn-plain btn-icon"
          aria-label={CLOSE_LABEL}
          onClick={close}
        >
          <Icon name="close" className="ic" />
        </button>
      )}
    </div>
  );
}

export function MessageStack() {
  const shown = useSyncExternalStore(MESSAGES.subscribe, MESSAGES.shown);
  const modal = useTopmostModal();

  useEffect(() => {
    window.addEventListener("keydown", escapeNewest);

    return () => {
      window.removeEventListener("keydown", escapeNewest);
    };
  }, []);

  const stack = (
    <section className="msgs" aria-label={MESSAGES_LABEL} aria-live="polite">
      {shown.map((message) => (
        <MessageCard key={message.key} message={message} />
      ))}
    </section>
  );

  return modal === null ? stack : createPortal(stack, modal);
}
