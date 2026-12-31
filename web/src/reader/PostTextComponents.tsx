import { use } from "react";
import type { ReactNode } from "react";

import {
  FOOTNOTE_LABEL,
  FOOTNOTE_LABEL_ID,
  TASK_BOX,
} from "../../../src/core/contract/projection-markers.ts";
import { TEXT } from "../../../src/core/contract/text-projection.ts";
import type { HastNode } from "../../../src/core/contract/text-projection.ts";
import { CodeBlock, CodeParts } from "./CodeBlock.tsx";
import type { CodePart } from "./CodeBlock.tsx";
import { Mark } from "./Mark.tsx";
import type { MarkdownParts } from "./MarkdownTree.tsx";
import { tableName } from "./reader-text.ts";
import { FootnoteScope, Link, scoped, textOf } from "./ReaderLink.tsx";
import type { Generated } from "./ReaderLink.tsx";
import { Picture } from "./StoredPicture.tsx";
import { Wide } from "./Wide.tsx";
import { QuoteParagraph, QuoteBlock, useXQuotes } from "./XQuote.tsx";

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
  dir,
  id,
  className,
  children,
}: Readonly<Generated & { tag: "h3" | "h4" | "h5" }>) {
  const scope = use(FootnoteScope);

  return (
    <Tag
      dir={dir}
      id={scoped(scope, id)}
      tabIndex={-1}
      className={className}
      {...{ [FOOTNOTE_LABEL]: id === FOOTNOTE_LABEL_ID ? "" : undefined }}
    >
      {children}
    </Tag>
  );
}

function H3(props: Readonly<Generated>) {
  return <Heading tag="h3" {...props} />;
}

function H4(props: Readonly<Generated>) {
  return <Heading tag="h4" {...props} />;
}

function H5(props: Readonly<Generated>) {
  return <Heading tag="h5" {...props} />;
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
  return (
    <code dir="ltr" className="bg-tint px-1 py-0.5 font-keys text-[0.92em]">
      {children}
    </code>
  );
}

function Table({ node, children }: Readonly<WithNode & { children?: ReactNode }>) {
  return (
    <Wide name={tableName(columnsOf(node))}>
      <table className="w-full border-collapse font-ui text-body leading-ui">{children}</table>
    </Wide>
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
  h1: H3,
  h2: H3,
  h3: H4,
  h4: H5,
  h5: H5,
  h6: H5,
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
    <pre dir="auto" className="font-read whitespace-pre-wrap">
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
