import { BOT_SETUP_NAME } from "../base/text.ts";
import { useRead } from "../base/use-read.ts";
import { Ghosts } from "../frame/Ghosts.tsx";
import { PageFrame } from "../frame/PageFrame.tsx";
import { fetchGrokBotAddress, fetchGrokBotSettings } from "../settings/grok-bot-api.ts";
import { settled } from "../settings/settings-reads.ts";
import { BOT_SETUP_TEXT } from "./bot-setup-text.ts";
import { BotSetupSteps } from "./BotSetupSteps.tsx";
import type { BotSetupLoad } from "./BotSetupSteps.tsx";

const FAILED: BotSetupLoad = { view: { kind: "failed" }, address: { kind: "failed" } };

async function readBotSetup(signal: AbortSignal): Promise<BotSetupLoad> {
  const [view, address] = await Promise.all([
    settled(fetchGrokBotSettings, signal),
    settled(fetchGrokBotAddress, signal),
  ]);

  return { view, address };
}

export function BotSetupPage() {
  const loaded = useRead<BotSetupLoad | null>(readBotSetup, null, FAILED);

  return (
    <PageFrame title={BOT_SETUP_NAME} ready={loaded !== null}>
      <main className="pg-col" data-rows="steps" aria-busy={loaded === null}>
        {loaded === null ? (
          <Ghosts label={BOT_SETUP_TEXT.loading} />
        ) : (
          <BotSetupSteps initial={loaded} />
        )}
      </main>
    </PageFrame>
  );
}
