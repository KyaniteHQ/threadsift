import { createContext, use } from "react";

import type { HastNode } from "../../../src/core/contract/text-projection.ts";
import { POST_KEY } from "./highlight-target.ts";
import type { PartProps } from "./MarkdownTree.tsx";
import { textOf } from "./ReaderLink.tsx";
import { MARKDOWN_CLASS, PARAGRAPH_CLASS } from "./text-class.ts";
import { quoteAt } from "./x-quote-lines.ts";
import { XAttributionScope, XPostByline } from "./XPostByline.tsx";

type ElementProps = Pick<PartProps, "dir" | "children"> & {
  readonly node?: HastNode | undefined;
};

const Header = createContext<HastNode | undefined>(undefined);

export function useXQuotes(targetKey: string) {
  const scope = use(XAttributionScope);
  return targetKey === POST_KEY ? scope : null;
}

export function QuoteBlock({ node, dir, children }: Readonly<ElementProps>) {
  return (
    <blockquote dir={dir} className={MARKDOWN_CLASS["blockquote"]}>
      <Header value={node}>{children}</Header>
    </blockquote>
  );
}

export function QuoteParagraph({ node, dir, children }: Readonly<ElementProps>) {
  const header = use(Header);
  const quotes = use(XAttributionScope)?.quotes;
  const anchor = node?.children?.[0];
  const quote = node === undefined ? undefined : quoteAt(quotes, node);
  if (node === undefined || quote === undefined || anchor?.tagName !== "a") {
    return (
      <p dir={dir} className={PARAGRAPH_CLASS}>
        {children}
      </p>
    );
  }
  return (
    <p dir="ltr">
      <span hidden>{textOf(anchor)}</span>
      <XPostByline
        author={quote.author}
        statusId={quote.id}
        postedAt={quote.postedAt}
        text={(header?.children ?? [])
          .filter((child) => child !== node && child.tagName !== "blockquote")
          .map((child) => textOf(child))
          .join("")}
      />
    </p>
  );
}
