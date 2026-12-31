import { useCallback, useEffect, useRef, useState } from "react";

import { SETTINGS } from "../base/access-text.ts";
import type { RevealedToken } from "../kit/TokenReveal.tsx";
import { useAction, useActionFlow } from "../kit/use-settings-action.ts";
import type { Task } from "../kit/use-settings-action.ts";
import { BOT_STEPS } from "./bot-steps-text.ts";
import { createBotToken } from "./bot-token-api.ts";

type Action = "token";

const FAILED = { token: SETTINGS.tokenUnconfirmed } as const satisfies Record<Action, string>;

export function useBotToken(tokensChanged: () => void) {
  const [revealed, setRevealed] = useState<RevealedToken | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [refocus, setRefocus] = useState(false);
  const [read, setRead] = useState(false);
  const { flow, run } = useActionFlow<Action>(FAILED);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (refocus) container.current?.querySelector("button")?.focus();
  }, [refocus]);

  const task = useCallback<Task>(async () => {
    setUnconfirmed(false);
    setRevealed(null);
    setRefocus(false);

    const made = await createBotToken(read);

    if (made.kind !== "refused") tokensChanged();

    if (made.kind === "created") {
      const { token, value } = made.made;
      setRevealed({ name: token.name, value, scopes: token.scopes });

      return null;
    }

    setUnconfirmed(made.kind === "unconfirmed");

    return {
      kind: "error",
      text: made.kind === "unconfirmed" ? SETTINGS.tokenUnconfirmed : BOT_STEPS.tokenFailed,
    };
  }, [read, tokensChanged]);

  const make = useAction({ run, action: "token", task });
  const dismiss = useCallback(() => {
    setRevealed(null);
    setRefocus(true);
  }, []);

  return { flow, make, revealed, unconfirmed, container, dismiss, read, setRead };
}
