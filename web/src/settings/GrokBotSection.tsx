import { useCallback, useState } from "react";

import type { BotUpdateView } from "../../../src/core/contract/bot-install-contract.ts";
import { THREADSIFT_BOT_TEMPLATE_URL } from "../../../src/core/contract/grok-bot-contract.ts";
import type { GrokBotAddress, GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import { useSaved, viewOf } from "../base/loaded.ts";
import type { Loaded } from "../base/loaded.ts";
import { BOT_STEPS } from "../grok-bot/bot-steps-text.ts";
import { BotAddress } from "../grok-bot/BotAddress.tsx";
import { BotToken } from "../grok-bot/BotToken.tsx";
import { GROK_BOT_TEXT } from "../grok-bot/grok-bot-text.ts";
import { TestTask } from "../grok-bot/TestTask.tsx";
import { WebhookForm } from "../grok-bot/WebhookForm.tsx";
import { Alert } from "../kit/Alert.tsx";
import { GuideLink, Part } from "../kit/SettingParts.tsx";
import { BOT_UPDATE_TEXT } from "./bot-update-text.ts";
import { BotUpdates } from "./BotUpdates.tsx";
import { grokBotState, NOT_LOADED } from "./setting-state.ts";
import { SettingsSection } from "./SettingsSection.tsx";

function WebhookSteps({
  loaded,
  changed,
}: Readonly<{ loaded: Loaded<GrokBotView>; changed: (view: GrokBotView) => void }>) {
  const [saves, setSaves] = useState(0);

  const saved = useCallback(
    (view: GrokBotView) => {
      setSaves((count) => count + 1);
      changed(view);
    },
    [changed],
  );

  if (loaded.kind === "failed") return <Alert text={GROK_BOT_TEXT.loadFailed} />;

  return (
    <>
      <Part name={BOT_STEPS.step3Title} help={BOT_STEPS.step3Help}>
        <WebhookForm view={loaded.view} changed={saved} />
      </Part>
      <Part name={BOT_STEPS.step4Title} help={BOT_STEPS.step4Help}>
        <TestTask key={saves} view={loaded.view} />
      </Part>
    </>
  );
}

function stateOf(view: Loaded<GrokBotView>, update: Loaded<BotUpdateView>) {
  return view.kind === "failed" ? NOT_LOADED : grokBotState(view.view, viewOf(update));
}

export function GrokBotSection({
  initial,
  address,
  update,
  after,
  tokensChanged,
}: Readonly<{
  initial: Loaded<GrokBotView> | undefined;
  address: Loaded<GrokBotAddress> | undefined;
  update: Loaded<BotUpdateView> | undefined;
  after: () => void;
  tokensChanged: () => void;
}>) {
  const { saved: savedView, ready } = useSaved<GrokBotView>();
  const { saved: savedUpdate, ready: updated } = useSaved<BotUpdateView>();
  const view = savedView ?? initial;
  const updates = savedUpdate ?? update;

  const changed = useCallback(
    (next: GrokBotView) => {
      ready(next);
      after();
    },
    [after, ready],
  );

  if (view === undefined || updates === undefined || address === undefined) {
    return <SettingsSection id="grok-bot" state={null} />;
  }

  return (
    <SettingsSection id="grok-bot" state={stateOf(view, updates)}>
      <Part name={BOT_STEPS.step1Title} help={BOT_STEPS.step1Help}>
        <p>{BOT_STEPS.step1Body}</p>
        <GuideLink to={THREADSIFT_BOT_TEMPLATE_URL}>{BOT_STEPS.templateOpen}</GuideLink>
      </Part>
      <Part name={BOT_STEPS.step2Title} help={BOT_STEPS.step2Help}>
        <BotAddress address={address} />
        <BotToken tokensChanged={tokensChanged} />
      </Part>
      <WebhookSteps loaded={view} changed={changed} />
      <Part name={BOT_UPDATE_TEXT.title}>
        {updates.kind === "failed" ? (
          <Alert text={BOT_UPDATE_TEXT.loadFailed} />
        ) : (
          <BotUpdates view={updates.view} changed={updated} />
        )}
      </Part>
    </SettingsSection>
  );
}
