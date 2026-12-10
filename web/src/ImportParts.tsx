import { useId } from "react";
import type { ReactNode } from "react";

import { Alert } from "./Alert.tsx";
import type { SkippedNotice } from "./import-skipped.ts";
import {
  IMPORT,
  skippedLabel,
  skippedLead,
  skippedLineLabel,
  skippedMoreLabel,
} from "./import-text.ts";
import { useFilePicker } from "./use-file-picker.ts";
import type { ImportInput } from "./use-import-input.ts";
import { useLinksBox } from "./use-links-box.ts";

function Skipped({ notice: { reason, count, first } }: Readonly<{ notice: SkippedNotice }>) {
  const more = count - first.length;

  return (
    <div className="imp-skipped">
      <p>{skippedLabel(reason, count)}</p>
      <p className="label">{skippedLead(reason)}</p>
      <ul role="list" className="imp-lines">
        {first.map(({ row, text }) => (
          <li key={row}>
            <span className="imp-line">{skippedLineLabel(row)}</span>
            <span className="imp-text">{text}</span>
          </li>
        ))}
      </ul>
      {more > 0 ? <p className="fld-help">{skippedMoreLabel(more)}</p> : null}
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
  const labelId = useId();
  const hintId = useId();

  const { picker, open, read } = useFilePicker(choose, !locked);

  return (
    <div className="imp-part imp-file">
      <span id={labelId} className="label">
        {IMPORT.fileLabel}
      </span>
      <p id={hintId} className="fld-help">
        {IMPORT.fileHint}
      </p>
      <div>
        <button
          type="button"
          className="btn"
          aria-disabled={locked}
          aria-describedby={`${labelId} ${hintId}`}
          onClick={open}
        >
          {IMPORT.fileButton}
        </button>
      </div>
      <input
        ref={picker}
        type="file"
        hidden
        accept=".csv,.txt,text/csv,text/plain"
        tabIndex={-1}
        onChange={read}
      />
      <Alert text={fileFailed ? IMPORT.fileFailed : null} />
    </div>
  );
}

export function PastePart({
  input,
  locked,
  children,
}: Readonly<{
  input: ImportInput;
  locked: boolean;
  children: ReactNode;
}>) {
  const id = useId();
  const hintId = useId();
  const { box, finishLine } = input;
  const { onChange, onCompositionEnd } = useLinksBox(input);

  return (
    <div className="imp-part">
      <label className="label" htmlFor={id}>
        {IMPORT.boxLabel}
      </label>
      <p id={hintId} className="fld-help">
        {IMPORT.boxHint}
      </p>
      <textarea
        id={id}
        className="imp-box"
        value={box.composing ?? box.text}
        readOnly={locked}
        rows={8}
        aria-describedby={hintId}
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="none"
        onChange={onChange}
        onCompositionEnd={onCompositionEnd}
        onBlur={finishLine}
      />
      {children}
    </div>
  );
}
