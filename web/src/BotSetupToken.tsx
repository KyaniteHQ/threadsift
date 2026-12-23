import { useCallback, useMemo, useRef } from "react";

import { TOKENS_SETTINGS_PATH } from "./address.ts";
import { BOT_SETUP_TEXT } from "./bot-setup-text.ts";
import { CheckOption } from "./CheckOption.tsx";
import { HelpTip } from "./HelpTip.tsx";
import { InternalLink } from "./InternalLink.tsx";
import { SettingsActions, SettingsResult } from "./SettingsForm.tsx";
import { TokenReveal } from "./TokenReveal.tsx";
import { useBotToken } from "./use-bot-token.ts";
import { outcomeOf, runningAction } from "./use-settings-action.ts";
import type { ActionButton } from "./use-settings-action.ts";

export function BotSetupToken() {
  const container = useRef<HTMLDivElement>(null);
  const { flow, make, revealed, uncertain, dismiss, read, setRead } = useBotToken();
  const running = runningAction(flow);

  const close = useCallback(() => {
    dismiss();
    container.current?.querySelector<HTMLButtonElement>(".ai-actions button")?.focus();
  }, [dismiss]);

  const buttons = useMemo<ReadonlyArray<ActionButton<"token">>>(
    () => [
      {
        action: "token",
        label: BOT_SETUP_TEXT.createToken,
        busyLabel: BOT_SETUP_TEXT.creatingToken,
        blocked: false,
        onClick: make,
        secondary: true,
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
      <div className="acts">
        <SettingsActions running={running} buttons={buttons} />
        <HelpTip name={BOT_SETUP_TEXT.createToken} text={BOT_SETUP_TEXT.tokenHelp(read)} />
      </div>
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
