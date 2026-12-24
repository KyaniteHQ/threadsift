import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { Icon } from "./Icon.tsx";
import { escapeMessage, escapeNewest } from "./message-escape.ts";
import { MESSAGES, act, partsOf } from "./messages.ts";
import type { ShownMessage } from "./messages.ts";
import { QUIET_BUTTON } from "./SwapButton.tsx";
import { CLOSE_LABEL, MESSAGES_LABEL } from "./text.ts";
import { useTopmostModal } from "./topmost-modal.ts";
import { useEscapeDismissal } from "./use-escape-dismissal.ts";

function MessageText({ message }: Readonly<{ message: ShownMessage }>) {
  const { before, title, after } = partsOf(message);

  return (
    <p>
      {before}
      {title === null ? null : (
        <bdi dir="auto" className="msg-title">
          {title}
        </bdi>
      )}
      {after}
    </p>
  );
}

function MessageCard({ message }: Readonly<{ message: ShownMessage }>) {
  const { key, action } = message;
  const card = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    MESSAGES.close(key);
  }, [key]);

  useLayoutEffect(() => {
    card.current?.scrollIntoView({ block: "nearest" });
  }, []);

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
