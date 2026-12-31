import { RETRY_LABEL } from "../base/text.ts";
import { TEXT_BUTTON_CLASS } from "../kit/button-class.ts";
import { NOTICE_LINE_CLASS } from "./layout-class.ts";

export function TroubleLine({
  text,
  busy = false,
  retry,
}: Readonly<{ text: string; busy?: boolean; retry: () => void }>) {
  return (
    <div role="alert" className={NOTICE_LINE_CLASS}>
      <p className="text-body">{text}</p>
      <button
        type="button"
        className={TEXT_BUTTON_CLASS}
        aria-disabled={busy || undefined}
        aria-busy={busy || undefined}
        onClick={retry}
      >
        {RETRY_LABEL}
      </button>
    </div>
  );
}
