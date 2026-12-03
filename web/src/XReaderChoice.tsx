import type { XReaderChoice, XSettingsView } from "../../src/core/contract/x-settings-contract.ts";
import { filled } from "./filled.ts";
import { RadioChoice } from "./RadioChoice.tsx";
import { X_API_TEXT as copy, spendText, xAmount } from "./x-api-text.ts";
import type { XSectionView } from "./x-api.ts";
import { X_TEXT, READER_HELP, READER_LABELS } from "./x-text.ts";

const LABEL_ID = "x-reader-label";

const NOTE_ID = "x-reader-note";

function shownChoices(view: Readonly<XSettingsView>): readonly XReaderChoice[] {
  return view.choices.includes(view.reader) ? view.choices : [...view.choices, view.reader];
}

export function ReaderChoice({
  view,
  busy,
  pick,
}: Readonly<{ view: XSectionView; busy: boolean; pick: (reader: XReaderChoice) => void }>) {
  const { spend } = view;
  const item = xAmount(spend.itemLimitMicros);
  const reason = {
    "bot-ready": copy.autoBot,
    "cli-installed": copy.autoCli,
    "api-token-saved": filled(copy.autoApi, { item }),
    "no-reader": copy.autoNone,
  }[view.auto.because];
  return (
    <div className="stack" aria-busy={busy}>
      <span id={LABEL_ID} className="label">
        {X_TEXT.readerLabel}
      </span>
      <div
        role="radiogroup"
        className="st-seg"
        aria-labelledby={LABEL_ID}
        aria-describedby={NOTE_ID}
      >
        {shownChoices(view).map((reader) => (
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
      </div>
      <p id={NOTE_ID} className="fld-help">
        {reason}
      </p>
      <p className="fld-help">{spendText(spend)}</p>
      {view.reader === "auto" ? null : (
        <p className="fld-help">
          {view.reader === "x-api" ? copy.apiOnly : READER_HELP[view.reader]}
        </p>
      )}
    </div>
  );
}
