import { DISMISS_LABEL, RETRY_LABEL, STOP_LABEL } from "../base/text.ts";
import { NOTICE_LINE_CLASS } from "../frame/layout-class.ts";
import { TEXT_BUTTON_CLASS } from "../kit/button-class.ts";
import { saveLineOf } from "./save-line.ts";
import type { Paste } from "./use-paste.ts";

export function SaveNotice({
  paste: { shown, saving, retry, stop, dismiss },
}: Readonly<{ paste: Pick<Paste, "shown" | "saving" | "retry" | "stop" | "dismiss"> }>) {
  if (shown === null) return null;

  const { title, note, links, action, closes } = saveLineOf(shown);

  return (
    <div className={NOTICE_LINE_CLASS}>
      <div>
        <p className="text-body font-ctl">{title}</p>
        {note === null ? null : <p className="text-meta">{note}</p>}
        {links.length === 0 ? null : (
          <ul role="list" className="py-1 text-meta wrap-anywhere">
            {links.map((link) => (
              <li key={link}>{link}</li>
            ))}
          </ul>
        )}
      </div>
      {action === "stop" ? (
        <button type="button" className={TEXT_BUTTON_CLASS} onClick={stop}>
          {STOP_LABEL}
        </button>
      ) : null}
      {action === "retry" ? (
        <button
          type="button"
          className={TEXT_BUTTON_CLASS}
          aria-disabled={saving || undefined}
          onClick={retry}
        >
          {RETRY_LABEL}
        </button>
      ) : null}
      {closes ? (
        <button type="button" className={TEXT_BUTTON_CLASS} onClick={dismiss}>
          {DISMISS_LABEL}
        </button>
      ) : null}
    </div>
  );
}
