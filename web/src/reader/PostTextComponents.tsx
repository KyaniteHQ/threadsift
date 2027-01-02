import { createContext, use, useId } from "react";
import type { ReactNode } from "react";
import { z } from "zod";

import { FORMULA } from "../../../src/core/contract/formulas.ts";
import {
  FOOTNOTE_LABEL,
  FOOTNOTE_LABEL_ID,
} from "../../../src/core/contract/projection-markers.ts";
import { TEXT } from "../../../src/core/contract/text-projection.ts";
import type { HastNode } from "../../../src/core/contract/text-projection.ts";
import { APP_LANGUAGE, UNKNOWN_LANGUAGE } from "../base/language.ts";
import { CalloutHead } from "./Callout.tsx";
import { CALLOUT_HEAD } from "./callouts.ts";
import { codeLanguageOf } from "./code-languages.ts";
import type { CodeLanguage } from "./code-languages.ts";
import { CodeBlock } from "./CodeBlock.tsx";
import { CodeText } from "./CodeText.tsx";
import type { CodePart } from "./CodeText.tsx";
import { DiagramBlock, isDiagram } from "./DiagramBlock.tsx";
import { Formula, FormulaBlock } from "./Formula.tsx";
import { Mark } from "./Mark.tsx";
import type { MarkdownParts, PartProps } from "./MarkdownTree.tsx";
import type { HeadingTag } from "./post-headings.ts";
import { CELL_BREAK, DRAWING, DRAWING_DESCRIPTION } from "./raised-text.ts";
import { CellBreak, Drawing, DrawingDescription } from "./RaisedText.tsx";
import { TASK_LABEL, tableName } from "./reader-text.ts";
import { FootnoteScope, Link, classed, scoped, textOf } from "./ReaderLink.tsx";
import type { Generated } from "./ReaderLink.tsx";
import { Picture } from "./StoredPicture.tsx";
import { QuoteParagraph, QuoteBlock, useXQuotes } from "./XQuote.tsx";

const FENCE_LANGUAGE = "language-";

export const LanguageScope = createContext(UNKNOWN_LANGUAGE);

interface WithNode {
  readonly node?: HastNode | undefined;
}

function firstRow(node: Readonly<HastNode>): HastNode | null {
  for (const child of node.children ?? []) {
    if (child.type === "element") {
      if (child.tagName === "tr") return child;

      const inner = firstRow(child);

      if (inner !== null) return inner;
    }
  }

  return null;
}

function columnsOf(node: Readonly<HastNode> | undefined): number {
  const row = node === undefined ? null : firstRow(node);

  return (row?.children ?? []).filter((cell) => cell.type === "element").length;
}

type HeadingProps = Generated & Pick<PartProps, "data-slug">;

function Heading({
  tag: Tag,
  base,
  dir,
  id,
  className,
  children,
  "data-slug": slug,
}: Readonly<HeadingProps & { tag: HeadingTag; base: string }>) {
  const scope = use(FootnoteScope);
  const ownId = useId();

  return (
    <Tag
      dir={dir}
      lang={id === FOOTNOTE_LABEL_ID ? APP_LANGUAGE : undefined}
      id={scoped(scope, id) ?? ownId}
      tabIndex={-1}
      data-slug={slug}
      className={classed(base, className)}
      {...{ [FOOTNOTE_LABEL]: id === FOOTNOTE_LABEL_ID ? "" : undefined }}
    >
      {children}
    </Tag>
  );
}

function H2(props: Readonly<HeadingProps>) {
  return <Heading tag="h3" base="h h-2" {...props} />;
}

function H3(props: Readonly<HeadingProps>) {
  return <Heading tag="h4" base="h h-3" {...props} />;
}

function H4(props: Readonly<HeadingProps>) {
  return <Heading tag="h5" base="h h-3" {...props} />;
}

function highlightsOf(node: Readonly<HastNode>): string {
  return TEXT.parse(node.properties?.dataHighlights);
}

function codeIn(node: Readonly<HastNode> | undefined): HastNode | undefined {
  return node?.children?.find((child) => child.tagName === "code");
}

function languageIn(node: Readonly<HastNode> | undefined): CodeLanguage | null {
  const names = z.array(z.string()).catch([]).parse(codeIn(node)?.properties?.className);
  const written = names.find((name) => name.startsWith(FENCE_LANGUAGE)) ?? "";

  return codeLanguageOf(written.slice(FENCE_LANGUAGE.length));
}

function codePartsOf(node: Readonly<HastNode> | undefined): ReadonlyArray<CodePart> {
  const children = codeIn(node)?.children ?? [];
  let offset = 0;

  return children.map((child, at) => {
    const shown = textOf(child);
    const text = at === children.length - 1 ? shown.replace(/\n$/u, "") : shown;

    const part = {
      key: offset,
      text,
      highlights: child.tagName === "mark" ? highlightsOf(child) : null,
    };

    offset += shown.length;

    return part;
  });
}

function Block({ node }: Readonly<WithNode>) {
  const parts = codePartsOf(node);
  const language = languageIn(node);
  const key = parts.map(({ text }) => text).join("");

  if (language?.key === "math") return <FormulaBlock key={key} parts={parts} language={language} />;

  const Shown = isDiagram(language) ? DiagramBlock : CodeBlock;

  return <Shown key={key} parts={parts} language={language} />;
}

function Inline({ children }: Readonly<{ children?: ReactNode }>) {
  return <code className="il-code">{children}</code>;
}

function Table({ node, children }: Readonly<WithNode & { children?: ReactNode }>) {
  const language = use(LanguageScope);

  return (
    <div className="sxw tblw">
      <div className="tbl sx" lang={APP_LANGUAGE} data-label={tableName(columnsOf(node))}>
        <table lang={language}>{children}</table>
      </div>
    </div>
  );
}

function Task({ checked }: Readonly<{ checked?: boolean | undefined }>) {
  return (
    <input
      type="checkbox"
      className="task-box"
      checked={checked === true}
      disabled
      readOnly
      lang={APP_LANGUAGE}
      aria-label={TASK_LABEL}
    />
  );
}

const POST_TEXT_COMPONENTS: MarkdownParts = {
  h1: H2,
  h2: H2,
  h3: H3,
  h4: H4,
  h5: H4,
  h6: H4,
  a: Link,
  img: Picture,
  pre: Block,
  code: Inline,
  table: Table,
  input: Task,
  mark: Mark,
  [CALLOUT_HEAD]: CalloutHead,
  [FORMULA]: Formula,
  [CELL_BREAK]: CellBreak,
  [DRAWING]: Drawing,
  [DRAWING_DESCRIPTION]: DrawingDescription,
};

function Pasted({ node }: Readonly<WithNode>) {
  return (
    <pre className="rd-pasted">
      <CodeText parts={codePartsOf(node)} />
    </pre>
  );
}

const PASTED_COMPONENTS: MarkdownParts = { pre: Pasted };

const X_COMPONENTS: MarkdownParts = {
  ...POST_TEXT_COMPONENTS,
  p: QuoteParagraph,
  blockquote: QuoteBlock,
};

export function usePostTextComponents(targetKey: string, pasted: boolean) {
  const attribution = useXQuotes(targetKey);
  return {
    components: pasted ? PASTED_COMPONENTS : attribution ? X_COMPONENTS : POST_TEXT_COMPONENTS,
    quotes: attribution?.quotes,
  };
}
