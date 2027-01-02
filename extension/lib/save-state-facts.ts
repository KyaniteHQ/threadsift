import type { Tone } from "./page-look.ts";
import type { SaveState } from "./state.ts";
import { TEXT } from "./text.ts";

type SaveAction = "open-item" | "settings" | "retry" | "none";

export type Badge = "none" | "saved" | "not-saved";

type SavedState = Extract<SaveState, { readonly itemUrl: string }>;

type StateOf<State, Kind> = State extends { readonly kind: infer Of }
  ? Kind extends Of
    ? State
    : never
  : never;

type ActionOf<State extends SaveState> = State extends SavedState
  ? "open-item"
  : Exclude<SaveAction, "open-item">;

interface SaveStateFacts<Action extends SaveAction> {
  readonly text: string;
  readonly tone: Tone;
  readonly badge: Badge;
  readonly action: Action;
}

type SaveStateTable = {
  readonly [Kind in SaveState["kind"]]: SaveStateFacts<ActionOf<StateOf<SaveState, Kind>>>;
};

function notSaved<Action extends Exclude<SaveAction, "open-item">>(
  text: string,
  action: Action,
): SaveStateFacts<Action> {
  return { text, tone: "warn", badge: "not-saved", action };
}

export const SAVE_STATE_FACTS = {
  saving: {
    text: TEXT.saving,
    tone: "plain",
    badge: "none",
    action: "none",
  },
  saved: {
    text: TEXT.saved,
    tone: "ok",
    badge: "saved",
    action: "open-item",
  },
  "saved-link": {
    text: TEXT.savedLink,
    tone: "plain",
    badge: "saved",
    action: "open-item",
  },
  "saved-short": {
    text: TEXT.savedShort,
    tone: "plain",
    badge: "saved",
    action: "open-item",
  },
  "other-spelling": {
    text: TEXT.otherSpelling,
    tone: "plain",
    badge: "not-saved",
    action: "open-item",
  },
  "not-configured": notSaved(TEXT.notConfigured, "settings"),
  "access-missing": notSaved(TEXT.accessMissing, "settings"),
  "non-web-tab": notSaved(TEXT.nonWebTab, "none"),
  "unsupported-short": notSaved(TEXT.unsupportedShort, "none"),
  "unsupported-github": notSaved(TEXT.unsupportedGithub, "none"),
  "unsupported-x": notSaved(TEXT.unsupportedX, "none"),
  "page-blocked": notSaved(TEXT.pageBlocked, "retry"),
  "not-the-page": notSaved(TEXT.notThePage, "retry"),
  "token-refused": notSaved(TEXT.tokenRefused, "settings"),
  "delete-refused": notSaved(TEXT.deleteRefused, "settings"),
  "scope-refused": notSaved(TEXT.scopeRefused, "settings"),
  "access-refused": notSaved(TEXT.accessRefused, "settings"),
  "too-large": notSaved(TEXT.tooLarge, "none"),
  "private-link": notSaved(TEXT.privateLink, "none"),
  "budget-spent": notSaved(TEXT.budgetSpent, "none"),
  waiting: notSaved(TEXT.waiting, "none"),
  gone: notSaved(TEXT.gone, "none"),
  overtaken: notSaved(TEXT.overtaken, "retry"),
  restoring: notSaved(TEXT.restoring, "retry"),
  "name-not-found": notSaved(TEXT.nameNotFound, "retry"),
  "connection-refused": notSaved(TEXT.connectionRefused, "retry"),
  "timed-out": notSaved(TEXT.timedOut, "retry"),
  "secure-connection-failed": notSaved(TEXT.secureConnection, "retry"),
  unreachable: notSaved(TEXT.unreachable, "retry"),
  failed: notSaved(TEXT.failed, "retry"),
} satisfies SaveStateTable;

export function opensItem(state: Readonly<SaveState>): state is Readonly<SavedState> {
  return SAVE_STATE_FACTS[state.kind].action === "open-item";
}
