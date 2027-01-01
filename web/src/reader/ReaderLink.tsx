import { createContext, use, useCallback } from "react";
import type { MouseEvent } from "react";

import {
  FAILED_PICTURE,
  FOOTNOTE_BACKREF,
  FOOTNOTE_BACKREF_PROPERTY,
  FOOTNOTE_LABEL_ID,
  FOOTNOTE_REF,
  FOOTNOTE_REF_PROPERTY,
  isGenerated,
} from "../../../src/core/contract/projection-markers.ts";
import type { HastNode } from "../../../src/core/contract/text-projection.ts";
import { APP_LANGUAGE } from "../base/language.ts";
import { useInternalLink } from "../base/routing.ts";
import { BODY_SELECTOR } from "./highlight-target.ts";
import { scrollAndFocus } from "./jump-to-comments.ts";
import type { PartProps } from "./MarkdownTree.tsx";
import { useArrival } from "./place-arrival.ts";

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
  extends Generated, Pick<PartProps, "href" | "data-slug" | "aria-label" | "aria-describedby"> {
  readonly node?: HastNode | undefined;
  readonly failedPicture?: string | undefined;
}

function opensHighlight({ target }: Readonly<Pick<MouseEvent, "target">>): boolean {
  return target instanceof Element && target.closest("mark") !== null;
}

function HeadingLink({
  href,
  slug,
  className,
  children,
}: Readonly<Pick<Generated, "className" | "children"> & { href: string; slug: string }>) {
  const { end } = useArrival();

  const go = useInternalLink(
    useCallback(
      (event) => {
        const post = event.currentTarget.closest(BODY_SELECTOR);
        const heading = post?.querySelector<HTMLElement>(`[data-slug="${CSS.escape(slug)}"]`);

        if (heading === null || heading === undefined || opensHighlight(event)) return;

        end();
        scrollAndFocus(heading, "start");
      },
      [end, slug],
    ),
  );

  return (
    <a className={classed("il-a", className)} href={href} onClick={go}>
      {children}
    </a>
  );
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
  "data-slug": slug,
}: Readonly<LinkAttributes>) {
  const scope = use(FootnoteScope);

  if (href === undefined || href === "") return <span>{children}</span>;

  if (slug !== undefined) {
    return (
      <HeadingLink href={href} slug={slug} className={className}>
        {children}
      </HeadingLink>
    );
  }

  const inside = href.startsWith("#");

  if (inside && !(node !== undefined && isGenerated(node))) return <span>{children}</span>;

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
