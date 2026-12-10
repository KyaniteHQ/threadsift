import { useCallback, useMemo, useRef, useState } from "react";

import type { Scope } from "../../src/core/contract/agent-token-contract.ts";
import { fetchTokens } from "./access-api.ts";
import { BOT_SETUP_TEXT } from "./bot-setup-text.ts";
import { createBotToken } from "./bot-update-api.ts";
import { CheckOption } from "./CheckOption.tsx";
import { InternalLink } from "./InternalLink.tsx";
import { TOKENS_SETTINGS_PATH } from "./routing.ts";
import { SettingsActions, SettingsResult } from "./SettingsForm.tsx";
import { TokenReveal } from "./TokenReveal.tsx";
import { outcomeOf, runningAction, useAction, useActionFlow } from "./use-settings-action.ts";
import type { ActionButton, Task } from "./use-settings-action.ts";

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
        after.some(
          ({ id, name }) =>
            name === BOT_SETUP_TEXT.tokenName && !before.some((known) => known.id === id),
        ),
    };
  }
}

function useTokenMaking() {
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

export function BotSetupToken() {
  const container = useRef<HTMLDivElement>(null);
  const { flow, make, revealed, uncertain, dismiss, read, setRead } = useTokenMaking();
  const running = runningAction(flow);

  const close = useCallback(() => {
    dismiss();
    container.current?.querySelector<HTMLButtonElement>(".ai-actions button")?.focus();
  }, [dismiss]);

  const buttons = useMemo<ReadonlyArray<ActionButton<Action>>>(
    () => [
      {
        action: "token",
        label: BOT_SETUP_TEXT.createToken,
        busyLabel: BOT_SETUP_TEXT.creatingToken,
        blocked: false,
        onClick: make,
        secondary: false,
      },
    ],
    [make],
  );

  return (
    <div className="bs-token" ref={container}>
      <div className="tok-scope">
        <CheckOption
          label={BOT_SETUP_TEXT.tokenRead}
          hint={BOT_SETUP_TEXT.tokenReadHelp}
          checked={read}
          disabled={running !== null}
          onChange={setRead}
        />
      </div>
      <SettingsActions running={running} buttons={buttons} />
      <p className="fld-help">{BOT_SETUP_TEXT.tokenHelp(read)}</p>
      <SettingsResult outcome={outcomeOf(flow)} />
      {uncertain ? (
        <InternalLink className="fl-link" to={TOKENS_SETTINGS_PATH}>
          {BOT_SETUP_TEXT.tokenListLink}
        </InternalLink>
      ) : null}
      {revealed === null ? null : <TokenReveal {...revealed} done={close} />}
    </div>
  );
}
