import { type ChangeEvent, useCallback, useId, useMemo, useRef, useState } from "react";

import { fetchTokens } from "./access-api.ts";
import { BOT_SETUP_TEXT } from "./bot-setup-text.ts";
import { createBotToken } from "./bot-update-api.ts";
import { InternalLink } from "./InternalLink.tsx";
import { TOKENS_SETTINGS_PATH } from "./routing.ts";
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

type Attempt =
  | { readonly kind: "created"; readonly revealed: Revealed }
  | { readonly kind: "failed"; readonly uncertain: boolean };

async function attempt(read: boolean): Promise<Attempt> {
  const before = await fetchTokens();

  try {
    const { token, value } = await createBotToken(read);

    return { kind: "created", revealed: { name: token.name, value } };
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

function ReadOption({
  checked,
  toggle,
}: Readonly<{ checked: boolean; toggle: (checked: boolean) => void }>) {
  const id = useId();
  const helpId = useId();

  const change = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      toggle(event.currentTarget.checked);
    },
    [toggle],
  );

  return (
    <div className="tok-scope">
      <label className="tok-scope-name" htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          checked={checked}
          aria-describedby={helpId}
          onChange={change}
        />
        {BOT_SETUP_TEXT.tokenRead}
      </label>
      <p id={helpId} className="fld-help">
        {BOT_SETUP_TEXT.tokenReadHelp}
      </p>
    </div>
  );
}

export function BotSetupToken() {
  const container = useRef<HTMLDivElement>(null);
  const { flow, make, revealed, uncertain, dismiss, read, setRead } = useTokenMaking();

  const close = useCallback(() => {
    dismiss();
    container.current?.querySelector<HTMLButtonElement>(".ai-actions button")?.focus();
  }, [dismiss]);

  const buttons = useMemo<readonly ActionButton<Action>[]>(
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
      <ReadOption checked={read} toggle={setRead} />
      <SettingsActions running={runningAction(flow)} buttons={buttons} />
      <p className="fld-help">{BOT_SETUP_TEXT.tokenHelp}</p>
      <SettingsResult outcome={outcomeOf(flow)} />
      {uncertain ? (
        <InternalLink className="fl-link" to={TOKENS_SETTINGS_PATH}>
          {BOT_SETUP_TEXT.tokenListLink}
        </InternalLink>
      ) : null}
      {revealed === null ? null : (
        <TokenReveal name={revealed.name} value={revealed.value} done={close} />
      )}
    </div>
  );
}
