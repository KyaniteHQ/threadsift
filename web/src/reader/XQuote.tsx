import { createContext, use } from "react";
import type { ReactNode } from "react";

import type { HastNode } from "../../../src/core/contract/text-projection.ts";
import { POST_KEY } from "./highlight-target.ts";
import { quoteAt } from "./x-quote-lines.ts";
import { XAttributionScope, XPostByline } from "./XPostByline.tsx";

interface ElementProps {
  readonly dir?: string | undefined;
  readonly node?: HastNode | undefined;
  readonly children?: ReactNode;
}

const Header = createContext<HastNode | undefined>(undefined);

export function useXQuotes(targetKey: string) {
  const scope = use(XAttributionScope);
  return targetKey === POST_KEY ? scope : null;
}

export function QuoteBlock({ node, dir, children }: Readonly<ElementProps>) {
  return (
    <blockquote dir={dir}>
      <Header value={node}>{children}</Header>
    </blockquote>
  );
}

function nodeText(node: Readonly<HastNode>): string {
  return node.value ?? (node.children ?? []).map((child) => nodeText(child)).join("");
}

export function QuoteParagraph({ node, dir, children }: Readonly<ElementProps>) {
  const header = use(Header);
  const quotes = use(XAttributionScope)?.quotes;
  const anchor = node?.children?.[0];
  const quote = node === undefined ? undefined : quoteAt(quotes, node);
  if (node === undefined || quote === undefined || anchor?.tagName !== "a") {
    return <p dir={dir}>{children}</p>;
  }
  return (
    <p dir="ltr">
      <span hidden>{nodeText(anchor)}</span>
      <XPostByline
        author={quote.author}
        statusId={quote.id}
        postedAt={quote.postedAt}
        text={(header?.children ?? [])
          .filter((child) => child !== node && child.tagName !== "blockquote")
          .map((child) => nodeText(child))
          .join("")}
      />
    </p>
  );
}
