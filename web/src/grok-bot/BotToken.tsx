import { useMemo } from "react";

import { settingPath } from "../base/address.ts";
import { FORM_LINK_CLASS } from "../kit/button-class.ts";
import { CheckOption } from "../kit/CheckOption.tsx";
import { FORM_CLASS } from "../kit/form-class.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { SettingsActions, SettingsResult } from "../kit/SettingsForm.tsx";
import { TokenReveal } from "../kit/TokenReveal.tsx";
import { outcomeOf, runningAction } from "../kit/use-settings-action.ts";
import type { ActionButton } from "../kit/use-settings-action.ts";
import { BOT_STEPS } from "./bot-steps-text.ts";
import { useBotToken } from "./use-bot-token.ts";

export function BotToken({ tokensChanged }: Readonly<{ tokensChanged: () => void }>) {
  const { flow, make, revealed, unconfirmed, container, dismiss, read, setRead } =
    useBotToken(tokensChanged);
  const running = runningAction(flow);

  const buttons = useMemo<ReadonlyArray<ActionButton<"token">>>(
    () => [
      {
        action: "token",
        label: BOT_STEPS.createToken,
        busyLabel: BOT_STEPS.creatingToken,
        blocked: false,
        onClick: make,
        tone: "plain",
      },
    ],
    [make],
  );

  return (
    <div className={FORM_CLASS} ref={container}>
      {revealed === null ? (
        <>
          <CheckOption
            label={BOT_STEPS.tokenRead}
            hint={BOT_STEPS.tokenReadHelp}
            checked={read}
            disabled={running !== null}
            onChange={setRead}
          />
          <SettingsActions running={running} buttons={buttons} />
          <SettingsResult outcome={outcomeOf(flow)} />
          {unconfirmed ? (
            <InternalLink className={FORM_LINK_CLASS} to={settingPath("tokens")}>
              {BOT_STEPS.tokenListLink}
            </InternalLink>
          ) : null}
        </>
      ) : (
        <TokenReveal {...revealed} done={dismiss} />
      )}
    </div>
  );
}
