import { createContext, use, useId } from "react";
import type { ReactNode } from "react";

import {
  FOOTNOTE_LABEL,
  FOOTNOTE_LABEL_ID,
  TASK_BOX,
} from "../../../src/core/contract/projection-markers.ts";
import { TEXT } from "../../../src/core/contract/text-projection.ts";
import type { HastNode } from "../../../src/core/contract/text-projection.ts";
import { APP_LANGUAGE, UNKNOWN_LANGUAGE } from "../base/language.ts";
import { CodeBlock, CodeParts } from "./CodeBlock.tsx";
import type { CodePart } from "./CodeBlock.tsx";
import { Mark } from "./Mark.tsx";
import type { MarkdownParts } from "./MarkdownTree.tsx";
import type { HeadingTag } from "./post-headings.ts";
import { tableName } from "./reader-text.ts";
import { FootnoteScope, Link, classed, scoped, textOf } from "./ReaderLink.tsx";
import type { Generated } from "./ReaderLink.tsx";
import { Picture } from "./StoredPicture.tsx";
import { QuoteParagraph, QuoteBlock, useXQuotes } from "./XQuote.tsx";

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

function Heading({
  tag: Tag,
  base,
  dir,
  id,
  className,
  children,
}: Readonly<Generated & { tag: HeadingTag; base: string }>) {
  const scope = use(FootnoteScope);
  const ownId = useId();

  return (
    <Tag
      dir={dir}
      lang={id === FOOTNOTE_LABEL_ID ? APP_LANGUAGE : undefined}
      id={scoped(scope, id) ?? ownId}
      tabIndex={-1}
      className={classed(base, className)}
      {...{ [FOOTNOTE_LABEL]: id === FOOTNOTE_LABEL_ID ? "" : undefined }}
    >
      {children}
    </Tag>
  );
}

function H2(props: Readonly<Generated>) {
  return <Heading tag="h3" base="h h-2" {...props} />;
}

function H3(props: Readonly<Generated>) {
  return <Heading tag="h4" base="h h-3" {...props} />;
}

function H4(props: Readonly<Generated>) {
  return <Heading tag="h5" base="h h-3" {...props} />;
}

function highlightsOf(node: Readonly<HastNode>): string {
  return TEXT.parse(node.properties?.dataHighlights);
}

function codePartsOf(node: Readonly<HastNode> | undefined): ReadonlyArray<CodePart> {
  const children = node?.children?.find((child) => child.tagName === "code")?.children ?? [];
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

  return <CodeBlock key={parts.map(({ text }) => text).join("")} parts={parts} />;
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
    <span aria-hidden="true" {...{ [TASK_BOX]: "" }}>
      <bdi dir="ltr">{checked === true ? "[x]" : "[ ]"}</bdi>{" "}
    </span>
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
};

function Pasted({ node }: Readonly<WithNode>) {
  return (
    <pre className="rd-pasted">
      <CodeParts parts={codePartsOf(node)} />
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
