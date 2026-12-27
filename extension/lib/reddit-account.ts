import { browser } from "wxt/browser";
import type { z } from "zod";

import {
  REDDIT_SESSION_COOKIE,
  RedditAccountStateSchema,
} from "../../src/core/contract/reddit-account-contract.ts";
import type { RedditSessionInputSchema } from "../../src/core/contract/reddit-account-contract.ts";
import type { RedditConnectState } from "../../src/core/contract/reddit-relay-contract.ts";
import { exclusive, reconcileAccess } from "./access.ts";
import {
  holdsInstanceAccess,
  holdsRedditConnect,
  instanceAnswer,
  instanceRequest,
} from "./config.ts";
import type { Config } from "./config.ts";
import { loadConfig } from "./credentials.ts";
import { logFailure } from "./log.ts";
import { oneAtATime } from "./one-at-a-time.ts";
import type { RedditAnswer, RedditRequest } from "./state.ts";

const accountWrites = oneAtATime();

const COOKIE = { url: "https://www.reddit.com/", name: REDDIT_SESSION_COOKIE };

const FIRST_PARTY_ANY = import.meta.env.FIREFOX ? { firstPartyDomain: null } : {};

async function stateOf(response: Response): Promise<RedditConnectState> {
  switch (response.status) {
    case 200: {
      const answer = await instanceAnswer(response, RedditAccountStateSchema);

      if (answer === null) return "failed";

      return "kind" in answer ? "no-sealing-key" : answer.state;
    }

    case 401:
      return "token-refused";
    case 403:
      return "scope-refused";
    default:
      return "failed";
  }
}

async function call(
  config: Readonly<Config>,
  request: Readonly<{
    method: "GET" | "PUT" | "DELETE";
    body?: z.input<typeof RedditSessionInputSchema>;
  }>,
): Promise<RedditConnectState> {
  const reply = await instanceRequest(config, "/api/reddit-account", {
    ...request,
    event: "reddit-account-request-failed",
  });

  return reply.kind === "failed" ? "unreachable" : stateOf(reply.response);
}

type Cookie =
  | { readonly value: string }
  | {
      readonly state: Extract<RedditConnectState, "signed-out" | "multiple-sessions" | "failed">;
    };

async function sessionCookie(): Promise<Cookie> {
  try {
    const found = await browser.cookies.getAll({ ...COOKIE, ...FIRST_PARTY_ANY });
    const [only] = found;

    if (found.length === 0) return { state: "signed-out" };

    return found.length === 1 && only !== undefined
      ? { value: only.value }
      : { state: "multiple-sessions" };
  } catch (cause) {
    logFailure("reddit-cookie-failed", cause);

    return { state: "failed" };
  }
}

function readRedditState(config: Readonly<Config> | null): Promise<RedditConnectState> {
  return config === null ? Promise.resolve("unavailable") : call(config, { method: "GET" });
}

async function connectNow(config: Readonly<Config> | null): Promise<RedditConnectState> {
  if (config === null) return "unavailable";

  if (!(await holdsRedditConnect()) || !(await holdsInstanceAccess(config.origin))) {
    return "no-access";
  }

  const cookie = await sessionCookie();

  return "value" in cookie
    ? call(config, { method: "PUT", body: { session: cookie.value } })
    : cookie.state;
}

async function giveBackCookies(state: RedditConnectState): Promise<RedditConnectState> {
  try {
    await browser.permissions.remove({ permissions: ["cookies"] });
  } catch (cause) {
    logFailure("reddit-permission-remove-failed", cause);
  }

  await reconcileAccess();

  return (await browser.permissions.contains({ permissions: ["cookies"] })) ? "access-kept" : state;
}

async function disconnectNow(config: Readonly<Config> | null): Promise<RedditConnectState> {
  const state = config === null ? "none" : await call(config, { method: "DELETE" });

  return state === "none" || state === "no-sealing-key"
    ? exclusive(() => giveBackCookies(state))
    : state;
}

export function connectReddit(config: Readonly<Config> | null): Promise<RedditConnectState> {
  return accountWrites(() => connectNow(config));
}

function disconnectReddit(config: Readonly<Config> | null): Promise<RedditConnectState> {
  return accountWrites(() => disconnectNow(config));
}

const REDDIT_CALLS = {
  read: readRedditState,
  connect: connectReddit,
  disconnect: disconnectReddit,
} as const satisfies Record<
  RedditRequest["kind"],
  (config: Config | null) => Promise<RedditAnswer["state"]>
>;

export async function answerReddit({ kind }: Readonly<RedditRequest>): Promise<RedditAnswer> {
  return { state: await REDDIT_CALLS[kind](await loadConfig()) };
}
