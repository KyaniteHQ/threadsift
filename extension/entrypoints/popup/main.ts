import { INSTANCE_CALL_DEADLINE_MS } from "../../../src/core/contract/request-waits.ts";
import { MAIN_BUTTON_CLASS } from "../../../web/src/kit/button-class.ts";
import { openSettings } from "../../lib/config.ts";
import { logFailure } from "../../lib/log.ts";
import {
  STATUS_CLASS,
  brand,
  element,
  mainButton,
  replaceControls,
  say,
} from "../../lib/page-look.ts";
import { SAVE_PORT } from "../../lib/ports.ts";
import { SAVE_STATE_FACTS, opensItem } from "../../lib/save-state-facts.ts";
import {
  ANSWER_DEADLINE_MS,
  CAPTURE_DEADLINE_MS,
  ERROR_EVENT_WAIT_MS,
  SaveStateSchema,
  ask,
} from "../../lib/state.ts";
import type { SaveState } from "../../lib/state.ts";
import { TEXT } from "../../lib/text.ts";

const SAVE_DEADLINE_MS =
  ANSWER_DEADLINE_MS + CAPTURE_DEADLINE_MS + INSTANCE_CALL_DEADLINE_MS + ERROR_EVENT_WAIT_MS;

const PAGE_CLASS = "grid w-panel gap-4 p-5";

let saving = false;

const root = document.querySelector("#root");

if (root === null) throw new Error("the popup has no root element");

root.className = PAGE_CLASS;

const title = brand("Threadsift", { tabindex: "-1" });
const saveStatus = element("p", { class: STATUS_CLASS, role: "status" });
const saveActions = element("div", { class: "grid empty:hidden" });

root.replaceChildren(title, saveStatus, saveActions);

function openItem(itemUrl: string): HTMLAnchorElement {
  return element(
    "a",
    { class: MAIN_BUTTON_CLASS, href: itemUrl, target: "_blank", rel: "noreferrer" },
    TEXT.openItem,
  );
}

function actions(state: Readonly<SaveState>): Array<HTMLElement> {
  if (opensItem(state)) return [openItem(state.itemUrl)];

  const { action } = SAVE_STATE_FACTS[state.kind];

  switch (action) {
    case "settings":
      return [mainButton(TEXT.openSettings, () => void openSettings())];
    case "retry":
      return [mainButton(TEXT.tryAgain, () => void save())];
    case "none":
      return [];
    default:
      return action satisfies never;
  }
}

function show(state: Readonly<SaveState>): void {
  const { text, tone } = SAVE_STATE_FACTS[state.kind];

  say(saveStatus, text, tone);
  replaceControls(saveActions, title, actions(state));
}

async function save(): Promise<void> {
  if (saving) return;

  saving = true;
  show({ kind: "saving" });

  try {
    show(await ask(SAVE_PORT, SaveStateSchema, { deadlineMs: SAVE_DEADLINE_MS }));
  } catch (cause) {
    logFailure("popup-save-failed", cause);
    show({ kind: "failed" });
  }

  saving = false;
}

await save();
