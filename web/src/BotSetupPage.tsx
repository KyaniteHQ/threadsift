import type { GrokBotView } from "../../src/core/contract/grok-bot-contract.ts";
import { BOT_SETUP_TEXT } from "./bot-setup-text.ts";
import { BotSetupSteps } from "./BotSetupSteps.tsx";
import { fetchGrokBotSettings } from "./grok-bot-api.ts";
import { PageFrame } from "./PageFrame.tsx";
import type { Loaded } from "./settings-load-types.ts";
import { useRead } from "./use-read.ts";

const FAILED: Loaded<GrokBotView> = { kind: "failed" };

async function readWebhook(signal: AbortSignal): Promise<Loaded<GrokBotView>> {
  return { kind: "ready", view: await fetchGrokBotSettings(signal) };
}

export function BotSetupPage() {
  const loaded = useRead<Loaded<GrokBotView> | null>(readWebhook, null, FAILED);

  return (
    <PageFrame title={BOT_SETUP_TEXT.pageTitle} ready={loaded !== null}>
      <main className="pg-col bs-col">
        {loaded === null ? null : <BotSetupSteps initial={loaded} />}
      </main>
    </PageFrame>
  );
}
