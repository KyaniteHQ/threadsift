import { SETTINGS_CHANGED } from "../../src/core/contract/ai-contract.ts";
import type { ConnectNotice as Notice } from "../../src/core/contract/openrouter-contract.ts";
import { holdsSavedKey } from "./ai-api.ts";
import type { AiView } from "./ai-api.ts";
import { AI_TEXT } from "./ai-text.ts";
import { Alert } from "./Alert.tsx";

export function ConnectNotes({
  view,
  effortChosen,
}: Readonly<{ view: AiView; effortChosen: boolean }>) {
  return (
    <>
      <p className="fld-help">{view.connect ? AI_TEXT.connectHelp : AI_TEXT.connectUnavailable}</p>
      {view.connect && effortChosen ? (
        <p className="fld-help">{AI_TEXT.connectEffortNote}</p>
      ) : null}
    </>
  );
}

const FAILURE_TEXT = {
  incomplete: AI_TEXT.connectIncomplete,
  [SETTINGS_CHANGED]: AI_TEXT.connectSettingsChanged,
  "possible-orphan": AI_TEXT.connectPossibleOrphan,
} as const;

function holdsOpenRouterKey(view: Readonly<AiView>): boolean {
  const { settings } = view;

  return settings?.family === "http" && settings.provider === "openrouter" && holdsSavedKey(view);
}

export function ConnectNotice({ view, notice }: Readonly<{ view: AiView; notice: Notice | null }>) {
  if (notice === null) return null;

  if (notice === "connected" && holdsOpenRouterKey(view)) {
    return <output>{AI_TEXT.connected}</output>;
  }

  if (notice === "activation-pending" && holdsOpenRouterKey(view)) {
    return <output>{AI_TEXT.connectActivationPending}</output>;
  }

  return (
    <Alert
      text={
        FAILURE_TEXT[
          notice === "connected" || notice === "activation-pending" ? "incomplete" : notice
        ]
      }
    />
  );
}
