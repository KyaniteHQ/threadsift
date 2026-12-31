import { createContext, use } from "react";

import {
  FAILED_PICTURE,
  FOOTNOTE_BACKREF,
  FOOTNOTE_BACKREF_PROPERTY,
  FOOTNOTE_LABEL_ID,
  FOOTNOTE_REF,
  FOOTNOTE_REF_PROPERTY,
} from "../../../src/core/contract/projection-markers.ts";
import type { HastNode } from "../../../src/core/contract/text-projection.ts";
import { APP_LANGUAGE } from "../base/language.ts";
import type { PartProps } from "./MarkdownTree.tsx";

export const FootnoteScope = createContext("");

export function scoped(scope: string, id: string | undefined): string | undefined {
  return id === FOOTNOTE_LABEL_ID ? `${scope}-${id}` : id;
}

export type Generated = Pick<PartProps, "dir" | "id" | "className" | "children">;

export function classed(base: string, extra: string | undefined): string {
  return extra === undefined ? base : `${base} ${extra}`;
}

export function textOf(node: Readonly<HastNode>): string {
  return node.value ?? (node.children ?? []).map((inner) => textOf(inner)).join("");
}

interface LinkAttributes
  extends Generated, Pick<PartProps, "href" | "aria-label" | "aria-describedby"> {
  readonly node?: HastNode | undefined;
  readonly failedPicture?: string | undefined;
}

export function Link({
  node,
  href,
  id,
  className,
  children,
  "aria-label": label,
  "aria-describedby": describedBy,
  failedPicture,
}: Readonly<LinkAttributes>) {
  const scope = use(FootnoteScope);

  if (href === undefined || href === "") return <span>{children}</span>;

  const inside = href.startsWith("#");
  const shown = node === undefined ? "" : textOf(node).trim();
  const address =
    shown === href || URL.canParse(shown) || /^[^\s/]+[.@][^\s/]+(?:\/\S*)?$/u.test(shown);

  return (
    <a
      id={id}
      className={classed("il-a", className)}
      data-address={address || undefined}
      href={href}
      target={inside ? undefined : "_blank"}
      rel={inside ? undefined : "noopener noreferrer"}
      aria-label={label}
      lang={label === undefined ? undefined : APP_LANGUAGE}
      aria-describedby={scoped(scope, describedBy)}
      {...{
        [FOOTNOTE_REF]: node?.properties?.[FOOTNOTE_REF_PROPERTY],
        [FOOTNOTE_BACKREF]: node?.properties?.[FOOTNOTE_BACKREF_PROPERTY],
        [FAILED_PICTURE]: failedPicture,
      }}
    >
      {children}
    </a>
  );
}
