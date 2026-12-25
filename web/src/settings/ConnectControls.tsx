import { SETTINGS_CHANGED } from "../../../src/core/contract/ai-contract.ts";
import type { ConnectNotice as Notice } from "../../../src/core/contract/openrouter-contract.ts";
import type { AiView } from "../data/ai-api.ts";
import { AI_TEXT } from "../data/ai-text.ts";
import { Alert } from "../kit/Alert.tsx";

const FAILURE_TEXT = {
  incomplete: AI_TEXT.connectIncomplete,
  [SETTINGS_CHANGED]: AI_TEXT.connectSettingsChanged,
  "possible-orphan": AI_TEXT.connectPossibleOrphan,
} as const;

function holdsOpenRouterKey(view: Readonly<AiView>): boolean {
  const { settings } = view;

  return settings?.family === "http" && settings.provider === "openrouter" && view.keySaved;
}

export function ConnectNotice({ view, notice }: Readonly<{ view: AiView; notice: Notice | null }>) {
  if (notice === null) return null;

  if (notice === "connected" && holdsOpenRouterKey(view)) {
    return <output>{AI_TEXT.connected}</output>;
  }

  if (notice === "activation-pending" && holdsOpenRouterKey(view)) {
    return <output>{AI_TEXT.connectActivationPending}</output>;
  }

  if (!view.connect) return <Alert text={AI_TEXT.connectUnavailable} />;

  const failure = notice === "connected" || notice === "activation-pending" ? "incomplete" : notice;

  return (
    <Alert
      text={
        failure === "incomplete" && holdsOpenRouterKey(view)
          ? AI_TEXT.connectIncompleteSaved
          : FAILURE_TEXT[failure]
      }
    />
  );
}
