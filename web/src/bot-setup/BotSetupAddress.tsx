import type { GrokBotAddress } from "../../../src/core/contract/grok-bot-contract.ts";
import { Alert } from "../kit/Alert.tsx";
import { Command } from "../kit/Command.tsx";
import { HelpTip } from "../kit/HelpTip.tsx";
import { GROK_BOT_TEXT } from "../settings/grok-bot-text.ts";
import type { Loaded } from "../settings/settings-load-types.ts";
import { BOT_SETUP_TEXT } from "./bot-setup-text.ts";
import { BotSetupStep } from "./BotSetupStep.tsx";
import { BotSetupToken } from "./BotSetupToken.tsx";

function Address({ address }: Readonly<{ address: Loaded<GrokBotAddress> }>) {
  if (address.kind === "failed") return <Alert text={GROK_BOT_TEXT.loadFailed} />;

  const { view } = address;

  switch (view.state) {
    case "unset":
      return <p>{BOT_SETUP_TEXT.addressUnset}</p>;
    case "unusable":
      return <p>{BOT_SETUP_TEXT.addressUnusable}</p>;
    case "usable":
      return (
        <div>
          <div className="bs-label">
            <p className="label">{BOT_SETUP_TEXT.addressLabel}</p>
            <HelpTip name={BOT_SETUP_TEXT.addressLabel} text={BOT_SETUP_TEXT.addressHelp} />
          </div>
          <Command text={view.origin} />
        </div>
      );
    default: {
      const exhaustive: never = view;

      return exhaustive;
    }
  }
}

export function BotSetupAddress({ address }: Readonly<{ address: Loaded<GrokBotAddress> }>) {
  return (
    <BotSetupStep title={BOT_SETUP_TEXT.step2Title} help={BOT_SETUP_TEXT.step2Help}>
      <Address address={address} />
      <BotSetupToken />
    </BotSetupStep>
  );
}
