import type { GrokBotView } from "../../src/core/contract/grok-bot-contract.ts";
import { SettingsActions, SettingsResult } from "./SettingsForm.tsx";
import { useBotTaskTest } from "./use-bot-task-test.ts";

export function BotSetupTask({ view }: Readonly<{ view: GrokBotView | null }>) {
  const { buttons, running, result } = useBotTaskTest(view);

  return (
    <div className="bs-task">
      <SettingsActions running={running} buttons={buttons} />
      <SettingsResult outcome={result} />
    </div>
  );
}
