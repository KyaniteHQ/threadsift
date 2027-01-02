import { shownUrl } from "../../../src/core/contract/link-place.ts";
import { MESSAGES } from "../base/messages.ts";
import { INPUT_ERRORS, RETRY_LABEL } from "../base/text.ts";
import type { NoticeKey } from "../base/text.ts";
import type { SaveTarget } from "../store/api.ts";
import type { Origin } from "./shown.ts";
import type { SaveOutcome } from "./use-paste.ts";

const NOT_SAVED = "Couldn’t save “{title}”.";

const REASONS: Readonly<Partial<Record<NoticeKey, string>>> = {
  unreachable: "Couldn’t save “{title}” because Threadsift can’t be reached.",
  unanswered: "Couldn’t confirm whether “{title}” was saved.",
  restoring: "Couldn’t save “{title}” during a restore.",
  invalid: "Couldn’t save “{title}” because links must start with https:// or http://.",
  private: "Couldn’t save “{title}” because it isn’t reachable from the public internet.",
  overtaken: "Couldn’t save “{title}” because its waiting link was removed or changed.",
};

const RETRIED = {
  saving: "Saving “{title}”",
  saved: "Saved “{title}”.",
  waits: "“{title}” didn’t open. It is under Waiting links in the library.",
} as const;

const KEPT_WAITING: ReadonlySet<NoticeKey> = new Set(["waiting", "gone"]);

const keyOf = (url: string): string => `unsaved-link-${url}`;

export function isLost(target: SaveTarget, origin: Origin, notice: NoticeKey): boolean {
  return (
    target.kind === "paste" &&
    target.url !== "" &&
    (origin === "field" || target.replaces !== undefined) &&
    !KEPT_WAITING.has(notice)
  );
}

export function forgetUnsaved(url: string): void {
  MESSAGES.close(keyOf(url));
}

export function tellUnsaved(
  url: string,
  notice: NoticeKey,
  again: () => Promise<SaveOutcome>,
): void {
  const title = shownUrl(url);
  const show = (text: string) => {
    MESSAGES.show(keyOf(url), { text, title });
  };

  const retry = async () => {
    const closings = MESSAGES.titledClosings();

    show(RETRIED.saving);

    const outcome = await again();

    if (MESSAGES.titledClosings() !== closings) return;

    if (outcome.kind === "item") show(RETRIED.saved);
    else if (KEPT_WAITING.has(outcome.notice)) show(RETRIED.waits);
    else tellUnsaved(url, outcome.notice, again);
  };

  MESSAGES.showLast(keyOf(url), {
    text: REASONS[notice] ?? NOT_SAVED,
    title,
    ...(INPUT_ERRORS.has(notice)
      ? null
      : {
          action: {
            label: RETRY_LABEL,
            run: () => {
              void retry();
            },
          },
        }),
  });
}
