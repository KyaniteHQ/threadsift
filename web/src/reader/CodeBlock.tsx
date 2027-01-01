import { useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";

import { APP_LANGUAGE, UNKNOWN_LANGUAGE } from "../base/language.ts";
import { exceedsFold } from "./fold.ts";
import { highlightIds } from "./highlight-ids.ts";
import { useOpenOnReveal } from "./highlights-context.ts";
import { Mark } from "./Mark.tsx";
import { FOLD_HIDE, codeName, foldShowLabel } from "./reader-text.ts";

function useFoldable(box: RefObject<HTMLElement | null>): boolean {
  const [foldable, setFoldable] = useState(false);

  useLayoutEffect(() => {
    const element = box.current;

    if (element === null) return;

    const measure = (): void => {
      setFoldable(exceedsFold(element));
    };

    measure();
    void document.fonts.ready.then(measure);
  }, [box]);

  return foldable;
}

export interface CodePart {
  readonly key: number;
  readonly text: string;
  readonly highlights: string | null;
}

function idsOf(parts: ReadonlyArray<CodePart>): ReadonlyArray<number> {
  return parts.flatMap(({ highlights }) => (highlights === null ? [] : highlightIds(highlights)));
}

export function CodeParts({ parts }: Readonly<{ parts: ReadonlyArray<CodePart> }>) {
  return parts.map(({ key, text, highlights }) =>
    highlights === null ? (
      text
    ) : (
      <Mark key={key} data-highlights={highlights}>
        {text}
      </Mark>
    ),
  );
}

export function CodeBlock({ parts }: Readonly<{ parts: ReadonlyArray<CodePart> }>) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useOpenOnReveal(({ id }) => idsOf(parts).includes(id));
  const foldable = useFoldable(box);

  const lines = parts
    .map(({ text }) => text)
    .join("")
    .split("\n").length;

  function toggle(): void {
    setOpen((now) => !now);
  }

  return (
    <div ref={box} className={foldable && !open ? "code folded" : "code"}>
      <div className="sxw">
        <pre className="sx" lang={APP_LANGUAGE} data-label={codeName(lines)}>
          <code lang={UNKNOWN_LANGUAGE}>
            <CodeParts parts={parts} />
          </code>
        </pre>
      </div>
      {foldable ? (
        <button
          type="button"
          lang={APP_LANGUAGE}
          className="code-more"
          aria-expanded={open}
          onClick={toggle}
        >
          {open ? FOLD_HIDE : foldShowLabel(lines)}
        </button>
      ) : null}
    </div>
  );
}
