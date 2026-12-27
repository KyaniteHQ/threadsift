import type { GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import { useWebhookSave } from "../grok-bot/use-grok-bot-form.ts";
import { WebhookForm } from "../grok-bot/WebhookForm.tsx";
import { runningAction } from "../kit/use-settings-action.ts";

export function BotSetupWebhook({
  view,
  changed,
}: Readonly<{ view: GrokBotView; changed: (view: GrokBotView) => void }>) {
  const form = useWebhookSave(view, changed);

  return <WebhookForm view={view} form={form} running={runningAction(form.flow)} />;
}
