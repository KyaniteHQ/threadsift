import { useCallback, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { Icon } from "./Icon.tsx";
import { MESSAGES } from "./messages.ts";
import type { ShownMessage } from "./messages.ts";
import { QUIET_BUTTON } from "./SwapButton.tsx";
import { CLOSE_LABEL, MESSAGES_LABEL } from "./text.ts";
import { useTopmostModal } from "./topmost-modal.ts";
import { useEscapeDismissal } from "./use-escape-dismissal.ts";

function MessageCard({ message: { key, text, action } }: Readonly<{ message: ShownMessage }>) {
  const card = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    MESSAGES.close(key);
  }, [key]);

  const act = useCallback(() => {
    MESSAGES.close(key);
    action?.run();
  }, [action, key]);

  const acts = action?.onEscape === true;

  useEscapeDismissal(
    () => card.current?.contains(document.activeElement) === true,
    acts ? act : close,
  );

  return (
    <div ref={card} className="msg">
      <p>{text}</p>
      {action === undefined ? null : (
        <button type="button" className={QUIET_BUTTON} onClick={act}>
          {action.label}
        </button>
      )}
      {acts ? null : (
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

  const stack = (
    <section className="msgs" aria-label={MESSAGES_LABEL} aria-live="polite">
      {shown.map((message) => (
        <MessageCard key={message.key} message={message} />
      ))}
    </section>
  );

  return modal === null ? stack : createPortal(stack, modal);
}
