import { useCallback, useState } from "react";

import type { GrokBotView } from "../../src/core/contract/grok-bot-contract.ts";
import { Alert } from "./Alert.tsx";
import { BOT_SETUP_TEXT } from "./bot-setup-text.ts";
import { BotSetupAddress } from "./BotSetupAddress.tsx";
import type { BotSetupLoad } from "./BotSetupPage.tsx";
import { BotSetupStep } from "./BotSetupStep.tsx";
import { BotSetupTask } from "./BotSetupTask.tsx";
import { BotSetupTemplate } from "./BotSetupTemplate.tsx";
import { BotSetupWebhook } from "./BotSetupWebhook.tsx";
import { GROK_BOT_TEXT } from "./grok-bot-text.ts";
import { useSaved } from "./use-settings-load.ts";

function WebhookStep({
  loaded,
  saved,
}: Readonly<{ loaded: BotSetupLoad["view"]; saved: (view: GrokBotView) => void }>) {
  return (
    <BotSetupStep title={BOT_SETUP_TEXT.step3Title} help={BOT_SETUP_TEXT.step3Help}>
      {loaded.kind === "ready" ? (
        <BotSetupWebhook view={loaded.view} changed={saved} />
      ) : (
        <Alert text={GROK_BOT_TEXT.loadFailed} />
      )}
    </BotSetupStep>
  );
}

export function BotSetupSteps({ initial }: Readonly<{ initial: BotSetupLoad }>) {
  const { saved: updated, ready } = useSaved<GrokBotView>();
  const loaded = updated ?? initial.view;
  const [revision, setRevision] = useState(0);

  const saved = useCallback(
    (view: GrokBotView) => {
      ready(view);
      setRevision((current) => current + 1);
    },
    [ready],
  );

  return (
    <ol className="bs-steps" role="list">
      <BotSetupTemplate />
      <BotSetupAddress address={initial.address} />
      <WebhookStep loaded={loaded} saved={saved} />
      <BotSetupStep title={BOT_SETUP_TEXT.step4Title} help={BOT_SETUP_TEXT.step4Help}>
        <BotSetupTask key={revision} view={loaded.kind === "ready" ? loaded.view : null} />
      </BotSetupStep>
    </ol>
  );
}
