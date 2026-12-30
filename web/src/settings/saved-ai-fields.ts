import { GROK_BOT_PROVIDER } from "../../../src/core/contract/provider-families.ts";
import type { CliChoice } from "../../../src/core/contract/provider-families.ts";
import type { AiView } from "../data/ai-api.ts";

interface Saved {
  readonly model: string;
  readonly effort: string;
  readonly choice: CliChoice | undefined;
}

export function savedOf(offered: AiView["settings"]): Saved {
  const nothing = { model: "", effort: "", choice: undefined };

  if (offered === null || offered.provider === GROK_BOT_PROVIDER) return nothing;

  const { choice } = offered;

  return choice === "custom"
    ? { choice, model: offered.model ?? "", effort: offered.effort ?? "" }
    : { ...nothing, choice };
}
