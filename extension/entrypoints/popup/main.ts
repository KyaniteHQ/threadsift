import { openSettings } from "../../lib/config.ts";
import { logFailure } from "../../lib/log.ts";
import { newestRequest } from "../../lib/newest-request.ts";
import { button, element, mainButton, replaceControls, say } from "../../lib/page-look.ts";
import { SAVE_PORT } from "../../lib/ports.ts";
import {
  loadReddit,
  reconnectFromPopup,
  redditActions,
  redditLabel,
  redditStatusText,
  redditTone,
} from "../../lib/reddit-setting.ts";
import type { RedditView } from "../../lib/reddit-setting.ts";
import { SAVE_STATE_FACTS, leavesRedditUnknown, opensItem } from "../../lib/save-state-facts.ts";
import { SaveStateSchema, ask } from "../../lib/state.ts";
import type { SaveState } from "../../lib/state.ts";
import { TEXT } from "../../lib/text.ts";

const SAVE_DEADLINE_MS = 240_000;

let reddit: RedditView | null = null;
let saving = false;

const beginReddit = newestRequest();

const root = document.querySelector("#root");

if (root === null) throw new Error("the popup has no root element");

const title = element("h1", { tabindex: "-1" }, "Threadsift");
const saveStatus = element("p", { class: "ext-status", role: "status" });
const saveActions = element("div", { class: "ext-actions" });
const redditStatus = element("p", { class: "ext-status", role: "status" });
const redditButtons = element("div", { class: "ext-actions" });
const redditBlock = element("div", { class: "ext-form", hidden: "" }, redditStatus, redditButtons);

root.replaceChildren(title, saveStatus, saveActions, redditBlock);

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
      return [mainButton(TEXT.tryAgain, () => void saveAndOffer())];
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

function showReddit(view: Readonly<RedditView>): void {
  const controls = redditActions(view)
    .filter((action) => action !== "disconnect")
    .map((action) => button(redditLabel(action), () => void reconnect()));

  redditBlock.hidden = false;
  say(redditStatus, redditStatusText(view), redditTone(view));
  replaceControls(redditButtons, title, controls);
}

function moveReddit(next: RedditView): void {
  reddit = next;
  showReddit(next);
}

async function reconnect(): Promise<void> {
  if (reddit?.kind === "working") return;

  beginReddit();
  moveReddit({ kind: "working", access: false, action: "reconnect" });
  moveReddit({
    ...((await reconnectFromPopup()) ?? { kind: "expired", access: false }),
    action: "reconnect",
  });
}

function hideReddit(): void {
  if (redditBlock.contains(document.activeElement)) title.focus();

  reddit = null;
  redditBlock.hidden = true;
}

function withdrawReddit(): void {
  if (reddit?.kind === "working") return;

  beginReddit();
  hideReddit();
}

async function offerReconnect(): Promise<void> {
  if (reddit?.kind === "working") return;

  const isNewest = beginReddit();
  const view = await loadReddit();

  if (!isNewest()) return;

  if (view.kind === "expired") moveReddit(view);
  else hideReddit();
}

async function save(): Promise<SaveState> {
  show({ kind: "saving" });

  try {
    const answer = await ask(SAVE_PORT, SaveStateSchema, { deadlineMs: SAVE_DEADLINE_MS });

    show(answer);

    return answer;
  } catch (cause) {
    logFailure("popup-save-failed", cause);

    const failed: SaveState = { kind: "failed" };

    show(failed);

    return failed;
  }
}

async function saveAndOffer(): Promise<void> {
  if (saving) return;

  saving = true;
  withdrawReddit();

  const saved = await save();
  saving = false;

  if (leavesRedditUnknown(saved)) await offerReconnect();
}

await saveAndOffer();
