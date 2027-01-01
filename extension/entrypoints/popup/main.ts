import { shownUrl } from "../../../src/core/contract/link-place.ts";
import { openSettings } from "../../lib/config.ts";
import { logFailure } from "../../lib/log.ts";
import { element, mainButton, replaceControls, say } from "../../lib/page-look.ts";
import { SAVE_PORT } from "../../lib/ports.ts";
import { SAVE_STATE_FACTS, opensItem } from "../../lib/save-state-facts.ts";
import { SEND_DEADLINE_MS } from "../../lib/save-waits.ts";
import { ANSWER_DEADLINE_MS, CAPTURE_DEADLINE_MS, SaveAnswerSchema, ask } from "../../lib/state.ts";
import type { SaveState } from "../../lib/state.ts";
import { TEXT } from "../../lib/text.ts";

const SAVE_DEADLINE_MS = ANSWER_DEADLINE_MS + CAPTURE_DEADLINE_MS + SEND_DEADLINE_MS;

let saving = false;

const root = document.querySelector("#root");

if (root === null) throw new Error("the popup has no root element");

const title = element("h1", { tabindex: "-1" }, "Threadsift");
const saveStatus = element("p", { class: "ext-status", role: "status" });
const saveActions = element("div", { class: "ext-actions" });

const cutOffSaves = element("div", { class: "ext-cut-off", role: "status" });

root.replaceChildren(title, saveStatus, saveActions, cutOffSaves);

function openItem(itemUrl: string): HTMLAnchorElement {
  return element(
    "a",
    { class: "btn btn-acc", href: itemUrl, target: "_blank", rel: "noreferrer" },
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

function showCutOff(addresses: ReadonlyArray<string>): void {
  if (addresses.length === 0) return;

  const pages = addresses.map((href) =>
    element("a", { href, target: "_blank", rel: "noreferrer" }, shownUrl(href)),
  );

  cutOffSaves.replaceChildren(element("p", {}, TEXT.cutOff), ...pages);
}

async function save(): Promise<void> {
  if (saving) return;

  saving = true;
  show({ kind: "saving" });

  try {
    const { state, cutOff } = await ask(SAVE_PORT, SaveAnswerSchema, {
      deadlineMs: SAVE_DEADLINE_MS,
    });

    show(state);
    showCutOff(cutOff);
  } catch (cause) {
    logFailure("popup-save-failed", cause);
    show({ kind: "failed" });
  }

  saving = false;
}

await save();
