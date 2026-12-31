import type { GrokBotAddress } from "../../../src/core/contract/grok-bot-contract.ts";
import type { Loaded } from "../base/loaded.ts";
import { Alert } from "../kit/Alert.tsx";
import { Copyable } from "../kit/Copyable.tsx";
import { BOT_STEPS } from "./bot-steps-text.ts";
import { GROK_BOT_TEXT } from "./grok-bot-text.ts";

export function BotAddress({ address }: Readonly<{ address: Loaded<GrokBotAddress> }>) {
  if (address.kind === "failed") return <Alert text={GROK_BOT_TEXT.loadFailed} />;

  const { view } = address;

  switch (view.state) {
    case "unset":
      return <p>{BOT_STEPS.addressUnset}</p>;
    case "unusable":
      return <p>{BOT_STEPS.addressUnusable}</p>;
    case "usable":
      return (
        <Copyable label={BOT_STEPS.addressLabel} help={BOT_STEPS.addressHelp} value={view.origin} />
      );
    default:
      return view satisfies never;
  }
}
