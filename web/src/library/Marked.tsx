import { Fragment, useMemo } from "react";

import { searchMarks } from "../../../src/core/contract/search-marks.ts";

export function Marked({ text, words }: Readonly<{ text: string; words: ReadonlyArray<string> }>) {
  const marks = useMemo(() => searchMarks(text, words), [text, words]);

  return (
    <>
      {marks.map(({ at, end }, index) => (
        <Fragment key={at}>
          {text.slice(marks[index - 1]?.end ?? 0, at)}
          <mark className="bg-hl text-on-hl">{text.slice(at, end)}</mark>
        </Fragment>
      ))}
      {text.slice(marks.at(-1)?.end ?? 0)}
    </>
  );
}
