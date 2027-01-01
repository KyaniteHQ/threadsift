import { browser } from "wxt/browser";
import type { Browser } from "wxt/browser";

import { cutOffSaves, forgetSaves } from "./cut-off-saves.ts";
import { logFailure } from "./log.ts";
import { newestRequest } from "./newest-request.ts";
import { SAVE_STATE_FACTS } from "./save-state-facts.ts";
import type { Badge } from "./save-state-facts.ts";
import { savePage } from "./save.ts";
import type { SaveAnswer, SaveState } from "./state.ts";
import { TEXT } from "./text.ts";

const trackSave = newestRequest();
const unseenFailure = { shown: false };

const BADGE_TEXT: Readonly<Record<Badge, string>> = {
  none: "",
  saved: TEXT.badgeSaved,
  "not-saved": TEXT.badgeNotSaved,
};

let warned: Promise<void> = Promise.resolve();

async function warn(): Promise<void> {
  if ((await cutOffSaves()).size > 0) await showBadge("not-saved");
}

export function warnOfCutOffSaves(): void {
  warned = warn();
}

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
  void warned.then(() => showBadge("none"));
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
      const cutOff = await cutOffSaves();

      port.postMessage({ state, cutOff: [...new Set(cutOff.values())] } satisfies SaveAnswer);

      if (cutOff.size > 0) {
        await forgetSaves([...cutOff.keys()]);
        await showBadge("none");
      }

      return;
    } catch (cause) {
      logFailure(`${port.name}-answer-failed`, cause);
    }
  }

  const { badge } = SAVE_STATE_FACTS[state.kind];

  if (badge === "not-saved" || (await cutOffSaves()).size > 0) {
    unseenFailure.shown = true;
    await showBadge("not-saved");
  } else if (isNewest() && !unseenFailure.shown) {
    await showBadge(badge);
  }
}
