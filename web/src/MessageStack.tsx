import { useCallback, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { FLOAT_CLASS } from "./float.ts";
import { Icon } from "./Icon.tsx";
import { MESSAGES } from "./messages.ts";
import type { ShownMessage } from "./messages.ts";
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
    <div
      ref={card}
      className={`${FLOAT_CLASS} pointer-events-auto flex items-center gap-s2 rounded-r3 py-s2 pr-s2 pl-s4 text-meta leading-label`}
    >
      <p className="m-0 min-w-0 grow font-[500] wrap-anywhere">{text}</p>
      {action === undefined ? null : (
        <button type="button" className="btn min-h-target shrink-0" onClick={act}>
          {action.label}
        </button>
      )}
      {acts ? null : (
        <button
          type="button"
          className="btn btn-plain btn-icon min-h-target min-w-target"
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
    <section
      className="pointer-events-none fixed inset-x-s4 bottom-s4 z-(--z-popover) mx-auto flex max-w-pop flex-col gap-s2"
      aria-label={MESSAGES_LABEL}
      aria-live="polite"
    >
      {shown.map((message) => (
        <MessageCard key={message.key} message={message} />
      ))}
    </section>
  );

  return modal === null ? stack : createPortal(stack, modal);
}
