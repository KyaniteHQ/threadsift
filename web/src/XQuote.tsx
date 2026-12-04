import { createContext, type ReactNode, use } from "react";
import { z } from "zod";

import type { HastNode } from "../../src/core/contract/text-projection.ts";
import { XAttributionScope, XPostByline } from "./XPostByline.tsx";

interface ElementProps {
  readonly node?: HastNode | undefined;
  readonly children?: ReactNode;
}

const Header = createContext<HastNode | undefined>(undefined);

export function useXQuotes() {
  return use(XAttributionScope) !== null;
}

export function QuoteBlock({ node, children }: Readonly<ElementProps>) {
  const first = node?.children?.find((child) => child.type === "element");
  return (
    <blockquote>
      <Header value={first}>{children}</Header>
    </blockquote>
  );
}

function nodeText(node: Readonly<HastNode>): string {
  return node.value ?? (node.children ?? []).map((child) => nodeText(child)).join("");
}

export function QuoteParagraph({ node, children }: Readonly<ElementProps>) {
  const header = use(Header);
  const anchor = node?.children?.[0];
  if (header !== node || node?.children?.length !== 1 || anchor?.tagName !== "a")
    return <p>{children}</p>;
  const link = z.string().safeParse(anchor.properties?.href);
  if (!link.success) return <p>{children}</p>;
  const href = link.data;
  const handle = /^https:\/\/x\.com\/([A-Za-z0-9_]+)\/status\/[1-9]\d*$/u.exec(href)?.[1];
  const label = nodeText(anchor);
  if (handle === undefined || (label !== `@${handle}` && !label.startsWith(`@${handle} · `)))
    return <p>{children}</p>;
  return (
    <p>
      <XPostByline author={handle} permalink={href} postedAt={null} originalLabel={children} />
    </p>
  );
}
