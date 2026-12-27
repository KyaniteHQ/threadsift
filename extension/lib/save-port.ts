import { browser } from "wxt/browser";
import type { Browser } from "wxt/browser";

import { logFailure } from "./log.ts";
import { newestRequest } from "./newest-request.ts";
import { SAVE_STATE_FACTS } from "./save-state-facts.ts";
import { savePage } from "./save.ts";
import type { SaveState } from "./state.ts";
import { TEXT } from "./text.ts";

const trackSave = newestRequest();
const unseenFailure = { shown: false };

async function showBadge(text: string): Promise<void> {
  try {
    await browser.action.setBadgeText({ text });
  } catch (cause) {
    logFailure("save-badge-failed", cause);
  }
}

export async function serveSave(port: Browser.runtime.Port): Promise<void> {
  const isNewest = trackSave();
  unseenFailure.shown = false;
  void showBadge("");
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

  if (badge === TEXT.badgeNotSaved) unseenFailure.shown = true;
  else if (!isNewest() || unseenFailure.shown) return;

  await showBadge(badge);
}
