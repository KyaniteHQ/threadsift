import { browser } from "wxt/browser";

import {
  REDDIT_DEADLINE_MS,
  MULTIPLE_REDDIT_SESSIONS,
  type RedditConnectState,
} from "../../src/core/contract/reddit-relay-contract.ts";
import { REDDIT_PERMISSIONS, holdsRedditConnect, requestAccess } from "./config.ts";
import { logFailure } from "./log.ts";
import type { Tone } from "./page-look.ts";
import { REDDIT_PORT } from "./ports.ts";
import { RedditAnswerSchema, type RedditRequest, ask } from "./state.ts";
import { TEXT } from "./text.ts";

export interface RedditView {
  readonly kind: "loading" | "working" | "read-failed" | RedditConnectState;
  readonly access: boolean;
  readonly action?: RedditAction;
}

export type RedditAction = "connect" | "reconnect" | "disconnect";

interface Look {
  readonly text: string;
  readonly actions: readonly RedditAction[];
  readonly tone: Tone;
}

const LOOKS = {
  loading: { text: "", actions: [], tone: "plain" },
  working: { text: "", actions: [], tone: "plain" },
  unavailable: { text: "", actions: [], tone: "plain" },
  none: { text: TEXT.redditNone, actions: ["connect"], tone: "plain" },
  connected: { text: TEXT.redditConnected, actions: ["disconnect"], tone: "ok" },
  expired: { text: TEXT.redditExpired, actions: ["reconnect"], tone: "warn" },
  unreadable: { text: TEXT.redditUnreadable, actions: ["reconnect"], tone: "warn" },
  missing: { text: TEXT.redditMissing, actions: [], tone: "warn" },
  "no-access": { text: TEXT.redditNoAccess, actions: ["connect"], tone: "warn" },
  "multiple-sessions": { text: MULTIPLE_REDDIT_SESSIONS, actions: ["connect"], tone: "warn" },
  "signed-out": { text: TEXT.redditSignedOut, actions: ["connect"], tone: "warn" },
  "scope-refused": { text: TEXT.redditScopeRefused, actions: ["reconnect"], tone: "warn" },
  "token-refused": { text: TEXT.redditTokenRefused, actions: ["reconnect"], tone: "warn" },
  unreachable: { text: TEXT.redditUnreachable, actions: ["reconnect"], tone: "warn" },
  failed: { text: TEXT.redditReadFailed, actions: [], tone: "warn" },
  "read-failed": { text: TEXT.redditReadFailed, actions: [], tone: "warn" },
  "access-kept": { text: TEXT.redditAccessKept, actions: [], tone: "warn" },
} as const satisfies Record<RedditView["kind"], Look>;

const LABELS = {
  connect: TEXT.redditConnect,
  reconnect: TEXT.redditReconnect,
  disconnect: TEXT.redditDisconnect,
} as const satisfies Record<RedditAction, string>;

export function redditTone({ kind }: Readonly<RedditView>): Tone {
  return LOOKS[kind].tone;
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
  if (action !== undefined && (kind === "working" || kind === "failed"))
    return ACTION_TEXT[action][kind === "working" ? 0 : 1];
  return LOOKS[kind].text;
}

export function redditActions({
  kind,
  access,
  action,
}: Readonly<RedditView>): readonly RedditAction[] {
  const look = LOOKS[kind];
  const own: readonly RedditAction[] =
    look.tone === "warn" &&
    (kind === "failed" ||
      look.actions.some((offered) => offered === "reconnect" || offered === "connect")) &&
    action !== undefined
      ? [action]
      : look.actions;

  return access && kind !== "working" && !own.includes("disconnect") ? [...own, "disconnect"] : own;
}

async function viewOf(kind: RedditView["kind"]): Promise<RedditView> {
  return { kind, access: await holdsRedditConnect() };
}

async function askReddit(request: Readonly<RedditRequest>): Promise<RedditView> {
  try {
    const { state } = await ask(REDDIT_PORT, RedditAnswerSchema, {
      deadlineMs: REDDIT_DEADLINE_MS,
      request,
    });

    return await viewOf(state);
  } catch (cause) {
    logFailure("reddit-answer-failed", cause);

    return viewOf("failed");
  }
}

export async function loadReddit(): Promise<RedditView> {
  const view = await askReddit({ kind: "read" });

  return view.kind === "failed" ? { ...view, kind: "read-failed" } : view;
}

export async function connectRedditFromPage(): Promise<RedditView> {
  const granted = await requestAccess(
    () => browser.permissions.request(REDDIT_PERMISSIONS),
    "reddit-request-failed",
  );

  if (granted === null) return viewOf("failed");

  return granted ? askReddit({ kind: "connect" }) : viewOf("no-access");
}

export function disconnectRedditFromPage(): Promise<RedditView> {
  return askReddit({ kind: "disconnect" });
}

export async function reconnectFromPopup(): Promise<RedditView | null> {
  if (await holdsRedditConnect()) return askReddit({ kind: "connect" });

  await browser.runtime.openOptionsPage();

  return null;
}
