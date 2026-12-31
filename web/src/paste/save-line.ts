import { isGitHubLink } from "../../../src/core/contract/links.ts";
import { joinedText } from "../base/joined-text.ts";
import { INPUT_ERRORS, MAYBE_PRIVATE, NOTICES, noticeDetail } from "../base/text.ts";
import {
  STOPPING,
  endedNote,
  endedTitle,
  linksNamed,
  progressNote,
  savingTitle,
} from "./many-text.ts";
import type { Shown } from "./shown.ts";

export interface SaveLine {
  readonly title: string;
  readonly note: string | null;
  readonly links: ReadonlyArray<string>;
  readonly action: "retry" | "stop" | null;
  readonly closes: boolean;
}

export function saveLineOf(shown: Shown): SaveLine {
  if (shown.kind === "notice") {
    const { key, target } = shown;

    return {
      title: NOTICES[key],
      note: joinedText(
        [noticeDetail(key), key === "gone" && isGitHubLink(target.url) ? MAYBE_PRIVATE : null],
        " ",
      ),
      links: [],
      action: INPUT_ERRORS.has(key) ? null : "retry",
      closes: true,
    };
  }

  const { links, progress, ending } = shown;
  const total = links.length;

  if (ending === null || ending === "stopping") {
    return {
      title: ending === null ? savingTitle(total) : STOPPING,
      note: progressNote(progress, total),
      links: [],
      action: ending === null ? "stop" : null,
      closes: false,
    };
  }

  return {
    title: endedTitle(progress, ending, total),
    note: endedNote(progress, ending),
    links: linksNamed(progress),
    action: ending.kind === "finished" ? null : "retry",
    closes: true,
  };
}
