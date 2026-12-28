import { browser } from "wxt/browser";

import {
  REDDIT_DEADLINE_MS,
  MULTIPLE_REDDIT_SESSIONS,
} from "../../src/core/contract/reddit-relay-contract.ts";
import type { RedditConnectState } from "../../src/core/contract/reddit-relay-contract.ts";
import { REDDIT_PERMISSIONS, holdsRedditConnect, openSettings, requestAccess } from "./config.ts";
import { logFailure } from "./log.ts";
import type { Tone } from "./page-look.ts";
import { REDDIT_PORT } from "./ports.ts";
import { RedditAnswerSchema, ask } from "./state.ts";
import type { RedditRequest } from "./state.ts";
import { TEXT } from "./text.ts";

type IdleKind = "loading" | "read-failed" | Exclude<RedditConnectState, "failed">;
export type RedditView = { readonly access: boolean } & (
  | { readonly kind: IdleKind; readonly action?: RedditAction }
  | { readonly kind: "working" | "failed"; readonly action: RedditAction }
);

export type RedditAction = "connect" | "reconnect" | "disconnect";

interface Look {
  readonly text: string;
  readonly actions: ReadonlyArray<RedditAction>;
  readonly tone: Tone;
  readonly retry?: true;
}

const LOOKS = {
  loading: { text: "", actions: [], tone: "plain" },
  unavailable: { text: "", actions: [], tone: "plain" },
  none: { text: TEXT.redditNone, actions: ["connect"], tone: "plain" },
  connected: { text: TEXT.redditConnected, actions: ["disconnect"], tone: "ok" },
  expired: { text: TEXT.redditExpired, actions: ["reconnect"], tone: "warn", retry: true },
  unreadable: { text: TEXT.redditUnreadable, actions: ["reconnect"], tone: "warn", retry: true },
  "no-sealing-key": { text: TEXT.redditMissing, actions: [], tone: "warn" },
  "no-access": { text: TEXT.redditNoAccess, actions: ["connect"], tone: "warn", retry: true },
  "multiple-sessions": {
    text: MULTIPLE_REDDIT_SESSIONS,
    actions: ["connect"],
    tone: "warn",
    retry: true,
  },
  "signed-out": { text: TEXT.redditSignedOut, actions: ["connect"], tone: "warn", retry: true },
  "scope-refused": {
    text: TEXT.redditScopeRefused,
    actions: ["reconnect"],
    tone: "warn",
    retry: true,
  },
  "token-refused": {
    text: TEXT.redditTokenRefused,
    actions: ["reconnect"],
    tone: "warn",
    retry: true,
  },
  unreachable: { text: TEXT.redditUnreachable, actions: ["reconnect"], tone: "warn", retry: true },
  "read-failed": { text: TEXT.redditReadFailed, actions: [], tone: "warn" },
  "access-kept": { text: TEXT.redditAccessKept, actions: [], tone: "warn" },
} as const satisfies Record<IdleKind, Look>;

const LABELS = {
  connect: TEXT.redditConnect,
  reconnect: TEXT.redditReconnect,
  disconnect: TEXT.redditDisconnect,
} as const satisfies Record<RedditAction, string>;

export function redditTone({ kind }: Readonly<RedditView>): Tone {
  if (kind === "working") return "plain";
  return kind === "failed" ? "warn" : LOOKS[kind].tone;
}

export function redditLabel(action: RedditAction): string {
  return LABELS[action];
}

const ACTION_TEXT = {
  connect: [TEXT.connecting, TEXT.connectFailed],
  reconnect: [TEXT.reconnecting, TEXT.reconnectFailed],
  disconnect: [TEXT.disconnecting, TEXT.disconnectFailed],
} as const;

export function redditStatusText({ kind, action }: Readonly<RedditView>): string {
  if (kind === "working" || kind === "failed") {
    return ACTION_TEXT[action][kind === "working" ? 0 : 1];
  }
  return LOOKS[kind].text;
}

export function redditActions({
  kind,
  access,
  action,
}: Readonly<RedditView>): ReadonlyArray<RedditAction> {
  if (kind === "working") return [];
  const look = kind === "failed" ? { retry: true, actions: [] } : LOOKS[kind];
  const own: ReadonlyArray<RedditAction> =
    "retry" in look && action !== undefined ? [action] : look.actions;
  return access && !own.includes("disconnect") ? [...own, "disconnect"] : own;
}

async function connectGranted(): Promise<boolean> {
  try {
    return await holdsRedditConnect();
  } catch (cause) {
    logFailure("reddit-permission-read-failed", cause);

    return false;
  }
}

async function viewOf(kind: RedditConnectState, action?: RedditAction): Promise<RedditView> {
  const access = await connectGranted();
  if (kind === "failed") {
    return action === undefined ? { kind: "read-failed", access } : { kind, action, access };
  }
  return action === undefined ? { kind, access } : { kind, access, action };
}

async function askReddit(
  request: Readonly<RedditRequest>,
  action?: RedditAction,
): Promise<RedditView> {
  try {
    const { state } = await ask(REDDIT_PORT, RedditAnswerSchema, {
      deadlineMs: REDDIT_DEADLINE_MS,
      request,
    });

    return await viewOf(state, action);
  } catch (cause) {
    logFailure("reddit-answer-failed", cause);

    return viewOf("failed", action);
  }
}

export function loadReddit(): Promise<RedditView> {
  return askReddit({ kind: "read" });
}

export async function connectRedditFromPage(action: "connect" | "reconnect"): Promise<RedditView> {
  const granted = await requestAccess(
    () => browser.permissions.request(REDDIT_PERMISSIONS),
    "reddit-request-failed",
  );

  if (granted === null) return viewOf("failed", action);

  return granted ? askReddit({ kind: "connect" }, action) : viewOf("no-access", action);
}

export function disconnectRedditFromPage(): Promise<RedditView> {
  return askReddit({ kind: "disconnect" }, "disconnect");
}

export async function reconnectFromPopup(): Promise<RedditView | null> {
  if (await connectGranted()) return askReddit({ kind: "connect" }, "reconnect");

  await openSettings();

  return null;
}
