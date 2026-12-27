import { SETTINGS_CHANGED } from "../../../src/core/contract/ai-contract.ts";
import type { ConnectNotice as Notice } from "../../../src/core/contract/openrouter-contract.ts";
import type { AiView } from "../data/ai-api.ts";
import { Alert } from "../kit/Alert.tsx";
import { SettledAnnouncement } from "../kit/SettledAnnouncement.tsx";
import { AI_TEXT } from "./ai-text.ts";

const FAILURE_TEXT = {
  incomplete: AI_TEXT.connectIncomplete,
  [SETTINGS_CHANGED]: AI_TEXT.connectSettingsChanged,
  "possible-orphan": AI_TEXT.connectPossibleOrphan,
} as const;

function holdsOpenRouterKey(view: Readonly<AiView>): boolean {
  const { settings } = view;

  return settings?.family === "http" && settings.provider === "openrouter" && view.keySaved;
}

function doneText(view: Readonly<AiView>, notice: Notice): string | null {
  if (!holdsOpenRouterKey(view)) return null;

  if (notice === "connected") return AI_TEXT.connected;

  return notice === "activation-pending" ? AI_TEXT.connectActivationPending : null;
}

function failureText(view: Readonly<AiView>, notice: Notice): string {
  if (!view.connect) return AI_TEXT.connectUnavailable;

  const failure = notice === "connected" || notice === "activation-pending" ? "incomplete" : notice;

  return failure === "incomplete" && holdsOpenRouterKey(view)
    ? AI_TEXT.connectIncompleteSaved
    : FAILURE_TEXT[failure];
}

export function ConnectNotice({ view, notice }: Readonly<{ view: AiView; notice: Notice | null }>) {
  const done = notice === null ? null : doneText(view, notice);

  return (
    <>
      {done === null ? null : <p>{done}</p>}
      <SettledAnnouncement text={done ?? ""} />
      <Alert text={notice === null || done !== null ? null : failureText(view, notice)} />
    </>
  );
}
