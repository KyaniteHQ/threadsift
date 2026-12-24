import { useMemo } from "react";

import { settingPath } from "./address.ts";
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
  const { flow, make, revealed, unconfirmed, container, dismiss, read, setRead } = useBotToken();
  const running = runningAction(flow);

  const buttons = useMemo<ReadonlyArray<ActionButton<"token">>>(
    () => [
      {
        action: "token",
        label: BOT_SETUP_TEXT.createToken,
        busyLabel: BOT_SETUP_TEXT.creatingToken,
        blocked: false,
        onClick: make,
        tone: "outlined",
      },
    ],
    [make],
  );

  return (
    <div className="bs-token" ref={container}>
      {revealed === null ? (
        <>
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
          {unconfirmed ? (
            <InternalLink className="fl-link" to={settingPath("tokens")}>
              {BOT_SETUP_TEXT.tokenListLink}
            </InternalLink>
          ) : null}
        </>
      ) : (
        <TokenReveal {...revealed} done={dismiss} />
      )}
    </div>
  );
}
