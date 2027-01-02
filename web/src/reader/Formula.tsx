import { useCallback } from "react";
import type { ReactNode } from "react";

import { exactFormula } from "../../../src/core/contract/exact-quotes.ts";
import { APP_LANGUAGE, UNKNOWN_LANGUAGE } from "../base/language.ts";
import type { CodeLanguage } from "./code-languages.ts";
import { CodeBlock } from "./CodeBlock.tsx";
import { CodeText } from "./CodeText.tsx";
import type { CodePart } from "./CodeText.tsx";
import { highlightsWithin, joinedHighlights } from "./highlight-ids.ts";
import { Mark } from "./Mark.tsx";
import type { PartProps } from "./MarkdownTree.tsx";
import { FORMULA_LABEL } from "./reader-text.ts";
import { textOf } from "./ReaderLink.tsx";
import { useFormula } from "./use-formula.ts";

function Drawn({
  math,
  block,
  highlights,
  exact,
  children,
}: Readonly<{
  math: Element;
  block: boolean;
  highlights: string | null;
  exact?: string;
  children: ReactNode;
}>) {
  const place = useCallback(
    (box: HTMLElement | null) => {
      box?.replaceChildren(math);
    },
    [math],
  );

  const drawing = <span ref={place} />;

  return (
    <span className={block ? "sxw formula formula-block" : "sxw formula"} dir="ltr">
      <span className="sx" lang={APP_LANGUAGE} data-label={FORMULA_LABEL}>
        <span className="formula-in">
          <span className="formula-drawn" data-projection-ignore="">
            {highlights === null ? drawing : <Mark data-highlights={highlights}>{drawing}</Mark>}
          </span>
          <span
            className="formula-tex"
            lang={UNKNOWN_LANGUAGE}
            aria-hidden="true"
            data-exact={exact}
          >
            {children}
          </span>
        </span>
      </span>
    </span>
  );
}

export function Formula({
  node,
  children,
  "data-tex": tex = "",
  "data-block": block = false,
}: Readonly<PartProps>) {
  const math = useFormula(tex, block);
  const exact = exactFormula(textOf(node), tex);

  return math === null ? (
    <span dir="ltr" data-exact={exact}>
      {children}
    </span>
  ) : (
    <Drawn math={math} block={block} highlights={highlightsWithin(node)} exact={exact}>
      {children}
    </Drawn>
  );
}

export function FormulaBlock({
  parts,
  language,
}: Readonly<{ parts: ReadonlyArray<CodePart>; language: CodeLanguage }>) {
  const math = useFormula(parts.map(({ text }) => text).join(""), true);

  return math === null ? (
    <CodeBlock parts={parts} language={language} />
  ) : (
    <Drawn
      math={math}
      block
      highlights={joinedHighlights(parts.flatMap(({ highlights }) => highlights ?? []))}
    >
      <pre>
        <code>
          <CodeText parts={parts} />
        </code>
      </pre>
    </Drawn>
  );
}
