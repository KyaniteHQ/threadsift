import { browser } from "wxt/browser";
import type { Browser } from "wxt/browser";

import { logFailure } from "./log.ts";
import { newestRequest } from "./newest-request.ts";
import { SAVE_STATE_FACTS } from "./save-state-facts.ts";
import type { Badge } from "./save-state-facts.ts";
import { savePage } from "./save.ts";
import type { SaveState } from "./state.ts";
import { TEXT } from "./text.ts";

const trackSave = newestRequest();
const unseenFailure = { shown: false };

const BADGE_TEXT: Readonly<Record<Badge, string>> = {
  none: "",
  saved: TEXT.badgeSaved,
  "not-saved": TEXT.badgeNotSaved,
};

async function showBadge(badge: Badge): Promise<void> {
  try {
    await browser.action.setBadgeText({ text: BADGE_TEXT[badge] });
  } catch (cause) {
    logFailure("save-badge-failed", cause);
  }
}

export async function serveSave(port: Browser.runtime.Port): Promise<void> {
  const isNewest = trackSave();
  unseenFailure.shown = false;
  void showBadge("none");
  let popupOpen = true;

  port.onDisconnect.addListener(() => {
    popupOpen = false;
  });

  let state: SaveState;

  try {
    state = await savePage();
  } catch (cause) {
    logFailure(`${port.name}-answer-failed`, cause);

    if (popupOpen) {
      port.disconnect();

      return;
    }

    state = { kind: "failed" };
  }

  if (popupOpen) {
    try {
      port.postMessage(state);

      return;
    } catch (cause) {
      logFailure(`${port.name}-answer-failed`, cause);
    }
  }

  const { badge } = SAVE_STATE_FACTS[state.kind];

  if (badge === "not-saved") unseenFailure.shown = true;
  else if (!isNewest() || unseenFailure.shown) return;

  await showBadge(badge);
}
