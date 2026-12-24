import { useCallback, useState } from "react";

import type { Scope } from "../../src/core/contract/agent-token-contract.ts";
import { fetchTokens } from "./access-api.ts";
import { BOT_SETUP_TEXT } from "./bot-setup-text.ts";
import { createBotToken } from "./bot-update-api.ts";
import { useAction, useActionFlow } from "./use-settings-action.ts";
import type { Task } from "./use-settings-action.ts";

type Action = "token";

const FAILED = { token: BOT_SETUP_TEXT.tokenFailed } as const satisfies Record<Action, string>;

interface Revealed {
  readonly name: string;
  readonly value: string;
  readonly scopes: ReadonlyArray<Scope>;
}

type Attempt =
  | { readonly kind: "created"; readonly revealed: Revealed }
  | { readonly kind: "failed"; readonly uncertain: boolean };

async function attempt(read: boolean): Promise<Attempt> {
  const before = await fetchTokens();

  try {
    const { token, value } = await createBotToken(read);

    return { kind: "created", revealed: { name: token.name, value, scopes: token.scopes } };
  } catch {
    const after = await fetchTokens().catch(() => null);

    return {
      kind: "failed",
      uncertain:
        after === null ||
        after.some(({ id, botInstall }) => botInstall && !before.some((known) => known.id === id)),
    };
  }
}

export function useBotToken() {
  const [revealed, setRevealed] = useState<Revealed | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [read, setRead] = useState(false);
  const { flow, run } = useActionFlow<Action>(FAILED);

  const task = useCallback<Task>(async () => {
    setRevealed(null);
    setUncertain(false);

    const made = await attempt(read);

    if (made.kind === "created") {
      setRevealed(made.revealed);

      return null;
    }

    setUncertain(made.uncertain);

    return {
      kind: "error",
      text: made.uncertain ? BOT_SETUP_TEXT.tokenUncertain : BOT_SETUP_TEXT.tokenFailed,
    };
  }, [read]);

  const make = useAction({ run, action: "token", task });
  const dismiss = useCallback(() => {
    setRevealed(null);
  }, []);

  return { flow, make, revealed, uncertain, dismiss, read, setRead };
}
