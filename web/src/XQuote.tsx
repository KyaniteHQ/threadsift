import { createContext, use } from "react";
import type { ReactNode } from "react";
import { z } from "zod";

import type { HastNode } from "../../src/core/contract/text-projection.ts";
import { POST_KEY } from "./highlight-target.ts";
import { XAttributionScope, XPostByline } from "./XPostByline.tsx";

interface ElementProps {
  readonly dir?: string | undefined;
  readonly node?: HastNode | undefined;
  readonly children?: ReactNode;
}

const QuoteHref = z.string();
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
  const profiles = use(XAttributionScope)?.profiles;
  const anchor = node?.children?.[0];
  if (
    node === undefined ||
    header?.children?.find((child) => child.type === "element") !== node ||
    node?.children?.length !== 1 ||
    anchor?.tagName !== "a"
  ) {
    return <p dir={dir}>{children}</p>;
  }
  const link = QuoteHref.safeParse(anchor.properties?.href);
  if (!link.success) return <p dir={dir}>{children}</p>;
  const href = link.data;
  const parts = /^https:\/\/x\.com\/([^/]+)\/status\/(\d+)$/u.exec(href);
  const author = parts?.[1];
  const key = author?.toLowerCase();
  const profile =
    profiles && key !== undefined && Object.hasOwn(profiles, key) ? profiles[key] : null;
  const quote = profile?.quotes?.find(
    (entry) => entry.id === parts?.[2] && entry.line === node.position?.start.line,
  );
  if (author === undefined || !quote) return <p dir={dir}>{children}</p>;
  return (
    <p dir="ltr">
      <span hidden>{nodeText(anchor)}</span>
      <XPostByline
        author={author}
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
