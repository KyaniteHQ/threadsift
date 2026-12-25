import type { CliChoice, Provider } from "../../../src/core/contract/provider-families.ts";
import type { AiView } from "../data/ai-api.ts";

export interface Saved {
  readonly provider: Provider | undefined;
  readonly model: string;
  readonly effort: string;
  readonly choice: CliChoice | undefined;
  readonly address: string;
}

const NOTHING_SAVED: Saved = {
  provider: undefined,
  address: "",
  model: "",
  effort: "",
  choice: undefined,
};

export function savedOf(offered: AiView["settings"]): Saved {
  if (offered === null) return NOTHING_SAVED;

  const { provider } = offered;

  switch (offered.family) {
    case "http":
      return {
        ...NOTHING_SAVED,
        provider,
        address: provider === "openai-compatible" ? offered.baseUrl : "",
        model: offered.model,
        effort: offered.effort ?? "",
      };
    case "binding":
      return { ...NOTHING_SAVED, provider, model: offered.model };
    case "cli":
      return {
        ...NOTHING_SAVED,
        provider,
        choice: offered.choice,
        ...(offered.choice === "custom"
          ? { model: offered.model ?? "", effort: offered.effort ?? "" }
          : null),
      };
    case "bot":
      return { ...NOTHING_SAVED, provider };
    default: {
      const exhaustive: never = offered;

      return exhaustive;
    }
  }
}
