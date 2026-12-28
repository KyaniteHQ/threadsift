import { useCallback, useMemo } from "react";

import { redditSessionOf } from "../../../src/core/contract/reddit-account-contract.ts";
import type { RedditAccountView } from "../../../src/core/contract/reddit-account-contract.ts";
import type { SealedCredentialState } from "../../../src/core/contract/sealed-credential.ts";
import { useField } from "../base/use-form.ts";
import type { FieldState } from "../base/use-form.ts";
import type { Ticket } from "../base/use-ticket.ts";
import {
  fetchRedditAccount,
  removeRedditAccount,
  saveRedditAccount,
  verifyRedditAccount,
} from "../data/reddit-account-api.ts";
import { useAction, useActionForm } from "../kit/use-settings-action.ts";
import type { ActionButton, Outcome, RunAction, Task } from "../kit/use-settings-action.ts";
import { credentialReasons } from "./credential-reasons.ts";
import {
  accountProblem,
  REDDIT_ACCOUNT_TEXT,
  relayText,
  RESULT_TEXT,
} from "./reddit-account-text.ts";
import { askExtension } from "./reddit-relay.ts";
import type { ExtensionAnswer } from "./reddit-relay.ts";

export const REDDIT_ACCOUNT_STATE_ID = "reddit-account-state";

type Action = "save" | "verify" | "remove" | "reconnect";

const FAILED = {
  save: REDDIT_ACCOUNT_TEXT.connectFailed,
  verify: REDDIT_ACCOUNT_TEXT.verifyFailed,
  remove: REDDIT_ACCOUNT_TEXT.disconnectFailed,
  reconnect: REDDIT_ACCOUNT_TEXT.extensionUnconfirmed,
} as const satisfies Record<Action, string>;

type Changed = (view: RedditAccountView) => void;

type Reread = Readonly<{ changed: Changed; ticket: Ticket }>;

const RECONNECTABLE: ReadonlySet<RedditAccountView["state"]> = new Set([
  "none",
  "expired",
  "unreadable",
]);

const LABELS = {
  save: { label: REDDIT_ACCOUNT_TEXT.connect, busyLabel: REDDIT_ACCOUNT_TEXT.connecting },
  verify: { label: REDDIT_ACCOUNT_TEXT.verify, busyLabel: REDDIT_ACCOUNT_TEXT.verifying },
  remove: { label: REDDIT_ACCOUNT_TEXT.disconnect, busyLabel: REDDIT_ACCOUNT_TEXT.disconnecting },
} as const;

const EXTENSION_FIRST = {
  label: REDDIT_ACCOUNT_TEXT.connectExtension,
  busyLabel: REDDIT_ACCOUNT_TEXT.connectingExtension,
} as const;

const EXTENSION_AGAIN = {
  label: REDDIT_ACCOUNT_TEXT.reconnectExtension,
  busyLabel: REDDIT_ACCOUNT_TEXT.reconnectingExtension,
} as const;

function useConnect(session: FieldState, changed: Changed): Task {
  const { fail, clear, value } = session;

  return useCallback(async () => {
    fail(null);

    if (value === "") {
      fail(REDDIT_ACCOUNT_TEXT.valueNeeded);

      return null;
    }

    if (redditSessionOf(value) === null) {
      fail(REDDIT_ACCOUNT_TEXT.invalidValue);

      return null;
    }

    const response = await saveRedditAccount(value);

    if ("kind" in response) {
      return { kind: "error", text: RESULT_TEXT[response.reason] };
    }

    changed(response);
    clear();

    return { kind: "ok", text: REDDIT_ACCOUNT_TEXT.connected };
  }, [fail, clear, value, changed]);
}

async function refreshed({ changed, ticket }: Reread, outcome: Outcome): Promise<Outcome> {
  const signal = ticket.take();

  try {
    const view = await fetchRedditAccount(signal);

    if (!signal.aborted) changed(view);

    return outcome;
  } catch {
    if (signal.aborted) return outcome;

    return { kind: "error", text: `${outcome.text} ${REDDIT_ACCOUNT_TEXT.loadFailed}` };
  }
}

function relayOutcome(answer: ExtensionAnswer): Outcome {
  if (answer === "missing") return { kind: "error", text: REDDIT_ACCOUNT_TEXT.extensionMissing };

  if (answer === "unconfirmed") {
    return { kind: "error", text: REDDIT_ACCOUNT_TEXT.extensionUnconfirmed };
  }

  return { kind: answer === "connected" ? "ok" : "error", text: relayText(answer) };
}

function useVerify(reread: Reread): Task {
  return useCallback(async () => {
    const result = await verifyRedditAccount();

    return refreshed(reread, {
      kind: result === "ok" ? "ok" : "error",
      text: RESULT_TEXT[result],
    });
  }, [reread]);
}

function useReconnect(reread: Reread): Task {
  return useCallback(async () => {
    const answer = await askExtension();

    if (answer !== "unconfirmed") return refreshed(reread, relayOutcome(answer));

    const signal = reread.ticket.take();
    const view = await fetchRedditAccount(signal).catch(() => null);

    if (view === null || signal.aborted) return relayOutcome("unconfirmed");

    reread.changed(view);

    return relayOutcome(view.state === "connected" ? "connected" : "unconfirmed");
  }, [reread]);
}

function useDisconnect(changed: Changed): Task {
  return useCallback(async () => {
    changed(await removeRedditAccount());

    return { kind: "ok", text: REDDIT_ACCOUNT_TEXT.disconnected };
  }, [changed]);
}

const CREDENTIAL_OF = {
  "no-sealing-key": "no-sealing-key",
  none: "none",
  connected: "saved",
  expired: "saved",
  unreadable: "unreadable",
} as const satisfies Record<RedditAccountView["state"], SealedCredentialState>;

const WORDS = {
  noSealingKey: RESULT_TEXT["secret-missing"],
  noCredential: RESULT_TEXT["not-configured"],
  unreadable: null,
  removeNothing: REDDIT_ACCOUNT_TEXT.removeNothing,
} as const;

function unavailableOf({ state }: Readonly<RedditAccountView>) {
  return credentialReasons(CREDENTIAL_OF[state], WORDS);
}

function useExtensionButton(
  { state }: Readonly<RedditAccountView>,
  run: RunAction<Action>,
  reread: Reread,
) {
  const reconnectNow = useAction({
    run,
    action: "reconnect",
    task: useReconnect(reread),
  });

  const labels = state === "none" ? EXTENSION_FIRST : EXTENSION_AGAIN;
  const offered = RECONNECTABLE.has(state);

  const extension = useMemo<ReadonlyArray<ActionButton<Action>>>(
    () =>
      offered
        ? [
            {
              action: "reconnect",
              ...labels,
              blocked: false,
              onClick: reconnectNow,
            },
          ]
        : [],
    [offered, labels, reconnectNow],
  );

  return extension;
}

export function useRedditAccountForm(view: RedditAccountView, changed: Changed, ticket: Ticket) {
  const reread = useMemo(() => ({ changed, ticket }), [changed, ticket]);
  const session = useField();
  const saved = view.state !== "none" && view.state !== "no-sealing-key";

  const form = useActionForm<"verify", "reconnect">({
    check: "verify",
    failed: FAILED,
    tasks: {
      save: useConnect(session, changed),
      verify: useVerify(reread),
      remove: useDisconnect(changed),
    },
    labels: LABELS,
    unavailable: unavailableOf(view),
    explainedBy: accountProblem(view) === null ? undefined : REDDIT_ACCOUNT_STATE_ID,
    saveTone: RECONNECTABLE.has(view.state) ? "outlined" : "main",
  });

  const extension = useExtensionButton(view, form.run, reread);

  return { session, ...form, extension, saved };
}
