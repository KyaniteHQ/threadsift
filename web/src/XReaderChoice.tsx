import { maxSpendBefore } from "../../src/core/contract/x-api-contract.ts";
import type { XReaderChoice, XSettingsView } from "../../src/core/contract/x-settings-contract.ts";
import { filled } from "./filled.ts";
import { RadioChoice } from "./RadioChoice.tsx";
import { X_API_TEXT as copy, spendText, xAmount } from "./x-api-text.ts";
import type { XSectionView } from "./x-api.ts";
import { X_TEXT, READER_HELP, READER_LABELS } from "./x-text.ts";

const LABEL_ID = "x-reader-label";

const SPEND_ID = "x-reader-spend";

const NOTE_ID = "x-reader-note";

function shownChoices(view: Readonly<XSettingsView>): ReadonlyArray<XReaderChoice> {
  return view.choices.includes(view.reader) ? view.choices : [...view.choices, view.reader];
}

function autoReason(view: Readonly<XSectionView>) {
  const item = xAmount(view.spend.itemLimitMicros);
  return {
    "bot-ready": copy.autoBot,
    "cli-installed": copy.autoCli,
    "api-token-saved": filled(copy.autoApi, { item }),
    "no-reader": copy.autoNone,
  }[view.auto.because];
}

export function ReaderChoice({
  view,
  busy,
  pick,
}: Readonly<{ view: XSectionView; busy: boolean; pick: (reader: XReaderChoice) => void }>) {
  const { spend } = view;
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
            describedBy={reader === "x-api" ? SPEND_ID : undefined}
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
        {autoReason(view)}
      </p>
      <p id={SPEND_ID} className="fld-help">
        {spendText(spend)}
      </p>
      {spend.today.micros > maxSpendBefore(spend.dayLimitMicros, spend.itemLimitMicros) ? (
        <p className="fld-help">{copy.readsWait}</p>
      ) : null}
      {view.reader === "auto" || !view.choices.includes(view.reader) ? null : (
        <p className="fld-help">
          {view.reader === "x-api" ? copy.apiOnly : READER_HELP[view.reader]}
        </p>
      )}
    </div>
  );
}
