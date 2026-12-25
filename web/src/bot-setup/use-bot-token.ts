import { useCallback, useEffect, useRef, useState } from "react";

import type { Scope } from "../../../src/core/contract/agent-token-contract.ts";
import { SETTINGS } from "../base/access-text.ts";
import { useAction, useActionFlow } from "../kit/use-settings-action.ts";
import type { Task } from "../kit/use-settings-action.ts";
import { createBotToken } from "../settings/bot-update-api.ts";
import { BOT_SETUP_TEXT } from "./bot-setup-text.ts";

type Action = "token";

const FAILED = { token: BOT_SETUP_TEXT.tokenFailed } as const satisfies Record<Action, string>;

interface Revealed {
  readonly name: string;
  readonly value: string;
  readonly scopes: ReadonlyArray<Scope>;
}

export function useBotToken() {
  const [revealed, setRevealed] = useState<Revealed | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [refocus, setRefocus] = useState(false);
  const [read, setRead] = useState(false);
  const { flow, run } = useActionFlow<Action>(FAILED);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (refocus) container.current?.querySelector<HTMLButtonElement>(".ai-actions button")?.focus();
  }, [refocus]);

  const task = useCallback<Task>(async () => {
    setUnconfirmed(false);
    setRefocus(false);

    const made = await createBotToken(read);

    if (made.kind === "created") {
      const { token, value } = made.made;
      setRevealed({ name: token.name, value, scopes: token.scopes });

      return null;
    }

    setUnconfirmed(made.kind === "unconfirmed");

    return {
      kind: "error",
      text: made.kind === "unconfirmed" ? SETTINGS.tokenUnconfirmed : BOT_SETUP_TEXT.tokenFailed,
    };
  }, [read]);

  const make = useAction({ run, action: "token", task });
  const dismiss = useCallback(() => {
    setRevealed(null);
    setRefocus(true);
  }, []);

  return { flow, make, revealed, unconfirmed, container, dismiss, read, setRead };
}
