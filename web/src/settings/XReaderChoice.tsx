import { X_READER_CHOICES } from "../../../src/core/contract/x-settings-contract.ts";
import type { XReaderChoice } from "../../../src/core/contract/x-settings-contract.ts";
import { filled } from "../base/filled.ts";
import { X_API_TEXT as copy, xAmount } from "../base/x-api-text.ts";
import { BOT_STATES, READER_HELP, READER_LABELS, X_TEXT } from "../base/x-text.ts";
import { RadioChoice } from "../kit/RadioChoice.tsx";
import { Choices, SETTING_FORM, SETTING_NOTE, SettingRow } from "../kit/SettingParts.tsx";
import { SettingsResult } from "../kit/SettingsForm.tsx";
import type { Outcome } from "../kit/use-settings-action.ts";
import type { XSectionView } from "./x-api.ts";

const LABEL_ID = "x-reader-label";

const NOTE_ID = "x-reader-note";

function autoReason(view: Readonly<XSectionView>) {
  const item = xAmount(view.spend.itemLimitMicros);
  return {
    "bot-ready": copy.autoBot,
    "api-token-saved": filled(copy.autoApi, { item }),
    "no-reader": copy.autoNone,
  }[view.auto.because];
}

function helpOf(view: Readonly<XSectionView>): string {
  return view.reader === "auto" ? autoReason(view) : READER_HELP[view.reader];
}

function problemOf({ reader, auto, bot }: Readonly<XSectionView>): string | null {
  if (reader === "auto") return auto.because === "no-reader" ? copy.autoNone : null;

  return reader === "grok-bot" && bot !== "ready"
    ? filled(X_TEXT.botState, { state: BOT_STATES[bot] })
    : null;
}

export function ReaderChoice({
  view,
  busy,
  outcome,
  pick,
}: Readonly<{
  view: XSectionView;
  busy: boolean;
  outcome: Outcome | null;
  pick: (reader: XReaderChoice) => void;
}>) {
  const problem = problemOf(view);

  return (
    <div className={SETTING_FORM} aria-busy={busy}>
      <SettingRow id={LABEL_ID} name={X_TEXT.readerLabel} help={helpOf(view)} helpId={NOTE_ID}>
        <Choices labelledBy={LABEL_ID} describedBy={NOTE_ID}>
          {X_READER_CHOICES.map((reader) => (
            <RadioChoice
              key={reader}
              id={`x-reader-${reader}`}
              name={LABEL_ID}
              value={reader}
              label={READER_LABELS[reader]}
              checked={view.reader === reader}
              busy={busy}
              pick={pick}
            />
          ))}
        </Choices>
      </SettingRow>
      <div className={`${SETTING_NOTE} min-h-[1lh]`}>
        <SettingsResult outcome={outcome} />
        {outcome === null ? problem : null}
      </div>
    </div>
  );
}
