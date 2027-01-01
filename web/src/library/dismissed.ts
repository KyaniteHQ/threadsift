import type { DismissNotice } from "../../../src/core/contract/notice-contract.ts";
import { MESSAGES } from "../base/messages.ts";
import { dismissNotice } from "../store/waiting-api.ts";
import { NOTICE_TEXT } from "./notice-text.ts";

const NOT_DISMISSED_KEY = "notice-not-dismissed";

export async function dismissed(notice: DismissNotice): Promise<boolean> {
  try {
    await dismissNotice(notice);

    return true;
  } catch {
    MESSAGES.showLast(NOT_DISMISSED_KEY, { text: NOTICE_TEXT.notDismissed });

    return false;
  }
}
