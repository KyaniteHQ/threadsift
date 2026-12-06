import { useCallback, useMemo, useState } from "react";

import {
  DEFAULT_SCOPES,
  DEFAULT_TOKEN_BUDGET,
} from "../../src/core/contract/agent-token-contract.ts";
import { createToken } from "./access-api.ts";
import { BOT_SETUP_TEXT } from "./bot-setup-text.ts";
import { SettingsActions, SettingsResult } from "./SettingsForm.tsx";
import { TokenReveal } from "./TokenReveal.tsx";
import {
  type ActionButton,
  type Task,
  outcomeOf,
  runningAction,
  useAction,
  useActionFlow,
} from "./use-settings-action.ts";

type Action = "token";

const FAILED = { token: BOT_SETUP_TEXT.tokenFailed } as const satisfies Record<Action, string>;

interface Revealed {
  readonly name: string;
  readonly value: string;
}

export function BotSetupToken() {
  const [revealed, setRevealed] = useState<Revealed | null>(null);
  const { flow, run } = useActionFlow<Action>(FAILED);

  const task = useCallback<Task>(async () => {
    const { token, value } = await createToken(
      BOT_SETUP_TEXT.tokenName,
      DEFAULT_SCOPES,
      DEFAULT_TOKEN_BUDGET,
    );

    setRevealed({ name: token.name, value });

    return null;
  }, []);

  const make = useAction({ run, action: "token", task });
  const dismiss = useCallback(() => {
    setRevealed(null);
  }, []);

  const buttons = useMemo<readonly ActionButton<Action>[]>(
    () => [
      {
        action: "token",
        label: BOT_SETUP_TEXT.makeToken,
        busyLabel: BOT_SETUP_TEXT.makingToken,
        blocked: false,
        onClick: make,
        secondary: false,
      },
    ],
    [make],
  );

  return (
    <div className="bs-token">
      <SettingsActions running={runningAction(flow)} buttons={buttons} />
      <p className="fld-help">{BOT_SETUP_TEXT.tokenHelp}</p>
      <SettingsResult outcome={outcomeOf(flow)} />
      {revealed === null ? null : (
        <TokenReveal name={revealed.name} value={revealed.value} done={dismiss} />
      )}
    </div>
  );
}
