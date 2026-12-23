import type { GrokBotAddress, GrokBotView } from "../../src/core/contract/grok-bot-contract.ts";
import { BOT_SETUP_TEXT } from "./bot-setup-text.ts";
import { BotSetupSteps } from "./BotSetupSteps.tsx";
import { Ghosts } from "./Ghosts.tsx";
import { fetchGrokBotAddress, fetchGrokBotSettings } from "./grok-bot-api.ts";
import { PageFrame } from "./PageFrame.tsx";
import type { Loaded } from "./settings-load-types.ts";
import { settled } from "./settings-reads.ts";
import { BOT_SETUP_NAME } from "./text.ts";
import { useRead } from "./use-read.ts";

export interface BotSetupLoad {
  readonly view: Loaded<GrokBotView>;
  readonly address: Loaded<GrokBotAddress>;
}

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
