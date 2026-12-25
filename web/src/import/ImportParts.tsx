import { useId } from "react";

import {
  IMPORT,
  skippedLabel,
  skippedLead,
  skippedLineLabel,
  skippedMoreLabel,
} from "../data/import-text.ts";
import { Alert } from "../kit/Alert.tsx";
import { HelpTip } from "../kit/HelpTip.tsx";
import { useFilePicker } from "../kit/use-file-picker.ts";
import type { SkippedNotice } from "./import-skipped.ts";
import type { ImportInput } from "./use-import-input.ts";
import { useLinksBox } from "./use-links-box.ts";

function Skipped({ notice: { reason, count, first } }: Readonly<{ notice: SkippedNotice }>) {
  const more = count - first.length;

  return (
    <div className="imp-skipped">
      <p>{skippedLabel(reason, count)}</p>
      <ul role="list" className="imp-lines" aria-label={skippedLead(reason)}>
        {first.map(({ row, text }) => (
          <li key={row}>
            <span className="imp-line">{skippedLineLabel(row)}</span>
            <span className="imp-text">{text}</span>
          </li>
        ))}
      </ul>
      {more > 0 ? <p>{skippedMoreLabel(more)}</p> : null}
    </div>
  );
}

export function SkippedLines({ notices }: Readonly<{ notices: ReadonlyArray<SkippedNotice> }>) {
  if (notices.length === 0) return null;

  return (
    <div className="imp-summary">
      {notices.map((notice) => (
        <Skipped key={notice.reason} notice={notice} />
      ))}
    </div>
  );
}

export function FilePart({ locked, input }: Readonly<{ locked: boolean; input: ImportInput }>) {
  const { choose, fileFailed } = input;
  const { picker, open, read } = useFilePicker(choose, !locked);

  return (
    <>
      <button type="button" className="btn btn-quiet" aria-disabled={locked} onClick={open}>
        {IMPORT.fileButton}
      </button>
      <input
        ref={picker}
        type="file"
        hidden
        accept=".csv,.txt,text/csv,text/plain"
        tabIndex={-1}
        onChange={read}
      />
      <Alert text={fileFailed ? IMPORT.fileFailed : null} />
    </>
  );
}

export function LinksPart({ input, locked }: Readonly<{ input: ImportInput; locked: boolean }>) {
  const id = useId();
  const helpId = useId();
  const { box, finishLine } = input;
  const { onChange, onCompositionEnd } = useLinksBox(input);

  return (
    <div>
      <div className="imp-label">
        <label className="label" htmlFor={id}>
          {IMPORT.boxLabel}
        </label>
        <HelpTip id={helpId} name={IMPORT.boxLabel} text={IMPORT.help} />
      </div>
      <textarea
        id={id}
        className="field-area imp-box"
        value={box.composing ?? box.text}
        readOnly={locked}
        aria-describedby={helpId}
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="none"
        onChange={onChange}
        onCompositionEnd={onCompositionEnd}
        onBlur={finishLine}
      />
    </div>
  );
}
