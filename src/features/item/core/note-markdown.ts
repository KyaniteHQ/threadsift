import { joinNoteParts } from "../../../core/kernel/markdown-escape.ts";
import {
  altText,
  imageOf,
  inlineImage,
  markdownTree,
  resourceLink,
  type MarkdownImage,
} from "../../../core/kernel/markdown-images.ts";

type BesideNote = (destination: string) => string | null | undefined;

function noteImage(image: Readonly<MarkdownImage>, beside: BesideNote): string {
  const name = beside(image.destination);
  if (name === null) return "";
  if (name !== undefined) return inlineImage(image, name);

  const url = image.destination
    .replaceAll("&", "&amp;")
    .replaceAll(/[<>\\\s]/gu, encodeURIComponent);
  const label = altText(image.alt || image.destination).replaceAll(/%{2,}/gu, (marks) =>
    "&#37;".repeat(marks.length),
  );
  return resourceLink(label, `<${url}>`, image.title);
}

export function noteMarkdown(markdown: string, beside: BesideNote): string {
  if (!/(?:<|!\[|\[\[|%%)/u.test(markdown)) return markdown;

  const { nodes, definition } = markdownTree(markdown);
  const parts: string[] = [];
  let cursor = 0;

  for (const node of nodes) {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined || start < cursor) continue;

    const raw = markdown.slice(start, end);
    let replacement: string;
    if (node.type === "image" || node.type === "imageReference") {
      const image = imageOf(node, definition);
      if (image === null) continue;
      const title = image.title ?? definition(node.identifier ?? "")?.title ?? null;
      replacement = noteImage({ ...image, title }, beside);
    } else if (node.type === "html" || node.type === "text") {
      replacement = noteSyntax(raw.replaceAll("<", "&lt;"));
    } else if (node.type === "code" || node.type === "inlineCode") {
      replacement = raw;
    } else {
      continue;
    }

    parts.push(noteSyntax(markdown.slice(cursor, start)), replacement);
    cursor = end;
  }

  parts.push(noteSyntax(markdown.slice(cursor)));
  return joinNoteParts(parts);
}

function noteSyntax(text: string): string {
  return text
    .replaceAll(/!(?=\[)/gu, "&#33;")
    .replaceAll("[[", "&#91;&#91;")
    .replaceAll(/%{2,}/gu, (marks) => "&#37;".repeat(marks.length));
}
