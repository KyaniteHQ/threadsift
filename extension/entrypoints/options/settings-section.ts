import { BUTTONS_CLASS, MAIN_BUTTON_CLASS } from "../../../web/src/kit/button-class.ts";
import { FIELD_CLASS, LABEL_CLASS } from "../../../web/src/kit/field-class.ts";
import { POPUP_CLASS } from "../../../web/src/kit/popup-class.ts";
import { instanceOrigin } from "../../lib/instance-origin.ts";
import { deferWhileWorking, newestRequest } from "../../lib/newest-request.ts";
import { STATUS_CLASS, element, helpButton, say } from "../../lib/page-look.ts";
import { loadSettings, saveSettings, tokenRefusal } from "../../lib/settings.ts";
import type { Failure, Refusal, SettingsState } from "../../lib/settings.ts";
import type { AddressCheck, ConfigView } from "../../lib/state.ts";
import { TEXT } from "../../lib/text.ts";

const REFUSAL_TEXT: Readonly<Record<Refusal, string>> = {
  address: TEXT.addressInvalid,
  token: TEXT.tokenMissing,
  "new-address-token": TEXT.tokenForNewAddress,
  access: TEXT.accessDenied,
};

const FAILURE_TEXT: Readonly<Record<Failure, string>> = {
  "not-saved": TEXT.settingsNotSaved,
  "not-saved-access-kept": TEXT.accessKeptNotSaved,
};

const CHECK_TEXT: Readonly<Record<AddressCheck, string>> = {
  works: TEXT.checkWorks,
  "name-not-found": TEXT.checkNameNotFound,
  "connection-refused": TEXT.checkConnectionRefused,
  "timed-out": TEXT.checkTimedOut,
  "secure-connection-failed": TEXT.checkSecureConnection,
  unreachable: TEXT.checkUnreachable,
  "not-instance": TEXT.checkNotInstance,
  "token-refused": TEXT.checkTokenRefused,
  "scope-refused": TEXT.checkScopeRefused,
  "check-failed": TEXT.checkFailed,
};

const HINT_CLASS = `${POPUP_CLASS} m-auto max-w-panel p-4 text-text supports-[position-area:block-end]:ms-0 supports-[position-area:block-end]:me-2 supports-[position-area:block-end]:mt-1 supports-[position-area:block-end]:mb-0 supports-[position-area:block-end]:[position-area:block-end_span-inline-end]`;

const address = element("input", {
  id: "address",
  type: "url",
  autocomplete: "off",
  class: FIELD_CLASS,
});
const token = element("input", {
  id: "token",
  type: "password",
  autocomplete: "off",
  class: FIELD_CLASS,
});
const addressHint = element("p", { id: "address-hint", class: HINT_CLASS }, TEXT.addressHint);
const tokenHint = element("p", { id: "token-hint", class: HINT_CLASS }, TEXT.tokenHint);
const result = element("p", {
  id: "settings-result",
  class: `${STATUS_CLASS} empty:absolute`,
  role: "status",
});

type Saved = Extract<SettingsState, { kind: "saved" }>;

type SettingsField = Readonly<Record<"input" | "hint", HTMLElement>>;

const fields: Readonly<Record<"address" | "token", SettingsField>> = {
  address: { input: address, hint: addressHint },
  token: { input: token, hint: tokenHint },
};

const saveButton = element(
  "button",
  { type: "submit", class: MAIN_BUTTON_CLASS },
  TEXT.saveSettings,
);

let settings: SettingsState = { kind: "loading" };
const beginSettings = newestRequest();
const settingsDeferral = deferWhileWorking();
let revision = 0;
let submittedRevision = 0;
let storedRevision = 0;

function changedSinceSubmit(): boolean {
  return revision !== submittedRevision;
}

function field(label: string, input: HTMLElement, hint: HTMLElement): HTMLDivElement {
  return element(
    "div",
    { class: "grid gap-1" },
    element(
      "div",
      { class: "flex items-center" },
      element("label", { for: input.id, class: LABEL_CLASS }, label),
      helpButton(
        TEXT.helpAbout.replace("{name}", () => label),
        hint,
      ),
    ),
    hint,
    input,
  );
}

function showTokenKept({ hasToken }: Readonly<ConfigView>): void {
  token.placeholder = hasToken ? TEXT.tokenKept : "";
}

function showStored(stored: Readonly<ConfigView>): void {
  address.value = stored.origin ?? "";
  token.value = "";
  storedRevision = revision;
  showTokenKept(stored);
}

function showStoredUnlessTyped(stored: Readonly<ConfigView>): void {
  if (revision === storedRevision) showStored(stored);
  else showTokenKept(stored);
}

function checkText({ check, accessKept }: Readonly<Saved>): string {
  if (changedSinceSubmit()) return TEXT.checkStale;

  return accessKept ? `${CHECK_TEXT[check]} ${TEXT.accessNotRemoved}` : CHECK_TEXT[check];
}

function showSaved(state: Readonly<Saved>): void {
  const settled = state.check === "works" && !changedSinceSubmit();

  storedRevision = submittedRevision;

  if (settled) showStored(state.stored);
  else showTokenKept(state.stored);

  say(result, checkText(state), settled && !state.accessKept ? "ok" : "warn");
}

function refusedField(state: Readonly<SettingsState>): SettingsField | null {
  if (state.kind !== "refused") return null;

  switch (state.reason) {
    case "address":
      return fields.address;
    case "token":
    case "new-address-token":
      return fields.token;
    case "access":
      return null;
    default:
      return state.reason satisfies never;
  }
}

function markRefused({ input, hint }: SettingsField, refused: boolean): void {
  if (refused) {
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", `${hint.id} ${result.id}`);
  } else {
    input.removeAttribute("aria-invalid");
    input.setAttribute("aria-describedby", hint.id);
  }
}

function markFields(state: Readonly<SettingsState>): void {
  const refused = refusedField(state);
  const missingToken =
    state.kind === "refused" &&
    tokenRefusal(state.stored, instanceOrigin(address.value), token.value) !== null;

  markRefused(fields.address, refused === fields.address && instanceOrigin(address.value) === null);
  markRefused(fields.token, refused === fields.token && missingToken);
}

function renderSettings(state: Readonly<SettingsState>): void {
  saveButton.disabled = isBusy(state);

  const refusedInput = refusedField(state)?.input ?? null;

  result.setAttribute(
    "aria-live",
    refusedInput !== null && document.activeElement !== refusedInput ? "off" : "polite",
  );
  markFields(state);

  switch (state.kind) {
    case "loading":
      say(result, "", "plain");
      break;
    case "unreadable":
      say(result, TEXT.settingsUnreadable, "warn");
      break;
    case "idle":
      showStoredUnlessTyped(state.stored);
      say(result, "", "plain");
      break;
    case "saving":
      say(result, TEXT.saving, "plain");
      break;
    case "saved":
      showSaved(state);
      break;
    case "refused":
      say(result, REFUSAL_TEXT[state.reason], "warn");

      if (refusedInput !== null) refusedInput.focus();
      break;
    case "failed":
      if (!changedSinceSubmit()) showStored(state.stored);
      say(result, FAILURE_TEXT[state.step], "warn");
      break;
    default:
      state satisfies never;
  }
}

type Busy = Extract<SettingsState, { kind: "loading" | "unreadable" | "saving" }>;

function isBusy(state: Readonly<SettingsState>): state is Readonly<Busy> {
  return state.kind === "loading" || state.kind === "unreadable" || state.kind === "saving";
}

function moveSettings(next: SettingsState): void {
  settings = next;
  renderSettings(next);
}

function restoreFocus(focused: Element | null): void {
  const lost = document.activeElement === null || document.activeElement === document.body;

  if (lost && focused instanceof HTMLElement && focused.isConnected) focused.focus();
}

async function saveAndCheck(stored: Readonly<ConfigView>): Promise<void> {
  const focused = document.activeElement;
  const next = await saveSettings(stored, { address: address.value, token: token.value });

  moveSettings(next);
  restoreFocus(focused);

  if (settingsDeferral.take()) void loadSettingsForm();
}

function submitSettings(): void {
  const current = settings;

  if (isBusy(current)) return;

  submittedRevision = revision;
  beginSettings();
  moveSettings({ kind: "saving", stored: current.stored });

  void saveAndCheck(current.stored);
}

function fieldChanged(): void {
  revision += 1;
  markFields(settings);
}

address.addEventListener("input", fieldChanged);

token.addEventListener("input", fieldChanged);

const form = element(
  "form",
  { class: "grid gap-4" },
  field(TEXT.addressLabel, address, addressHint),
  field(TEXT.tokenLabel, token, tokenHint),
  element("div", { class: BUTTONS_CLASS }, saveButton),
  result,
);

form.addEventListener("submit", (event) => {
  event.preventDefault();
  submitSettings();
});

renderSettings(settings);

export const settingsForm = form;

function showsOrDrafts({ origin }: Readonly<ConfigView>): boolean {
  return revision !== storedRevision || instanceOrigin(address.value) === origin;
}

function showLoaded(loaded: SettingsState): void {
  const current = settings;

  if (current.kind !== "loading" && current.kind !== "unreadable") {
    const { origin, hasToken } = current.stored;

    if (
      loaded.kind !== "idle" ||
      (loaded.stored.origin === origin &&
        loaded.stored.hasToken === hasToken &&
        showsOrDrafts(loaded.stored))
    ) {
      return;
    }
  }

  moveSettings(loaded);
}

export async function loadSettingsForm(): Promise<void> {
  if (settings.kind === "saving") {
    settingsDeferral.defer();

    return;
  }

  const isNewest = beginSettings();
  const loaded = await loadSettings();

  if (isNewest()) showLoaded(loaded);
}
