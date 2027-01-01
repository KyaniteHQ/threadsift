import type { CommentNode } from "../../../core/contract/comment-view.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import { keyOfFileRoute } from "../../../core/contract/file-keys.ts";
import { collapsed, splitLines } from "../../../core/contract/format.ts";
import type { Source } from "../../../core/contract/item-contract.ts";
import { communityOf } from "../../../core/contract/link-place.ts";
import { postMarkdown } from "../../../core/contract/pasted-text-contract.ts";
import {
  COMMENTS_TITLE,
  CONTEXT_LABEL,
  FROM_COMMENTS_LABEL,
  HIGHLIGHTS_TITLE,
  KEY_POINTS_LABEL,
  NOTE_TITLE,
  NOT_FOUND,
  SECTION_TITLES,
  STUB_TEXTS,
  UNTITLED,
  handleOf,
} from "../../../core/contract/reader-text.ts";
import {
  plainMarkdown,
  plainMarkdownWithAddresses,
  yamlScalar,
} from "../../../core/kernel/markdown-escape.ts";
import type { ItemDetail } from "../../item/core/item-detail.ts";
import { noteMarkdown } from "./note-markdown.ts";

const SLUG_CODE_POINTS = 80;

const SLUG_BYTES = 240;

const SLUG_FALLBACK = "item";

const NOTE_PREFIX = "note-";

const NOTE_SUFFIX = ".md";

function moment(milliseconds: number | null): string {
  return yamlScalar(milliseconds === null ? null : new Date(milliseconds).toISOString());
}

interface NoteHighlight {
  readonly exact: string;
  readonly note: string | null;
  readonly found: boolean;
}

export interface ItemNoteInput extends Readonly<
  Pick<
    ItemDetail,
    "id" | "source" | "kind" | "author" | "community" | "postedAt" | "savedAt" | "postText" | "tags"
  >
> {
  readonly fetchedAt: number | null;
  readonly url: string;
  readonly topic: string | null;
  readonly title: string | null;
  readonly keyPoints: ReadonlyArray<string>;
  readonly fromComments: ReadonlyArray<string>;
  readonly highlights: ReadonlyArray<NoteHighlight>;
  readonly note: string | null;
  readonly storedImages: ReadonlyArray<string>;
  readonly comments: ReadonlyArray<CommentNode>;
}

function titleOf({ title }: Readonly<Pick<ItemNoteInput, "title">>): string {
  const single = collapsed(title ?? "");

  return single === "" ? UNTITLED : plainMarkdownWithAddresses(single);
}

function frontMatter(input: Readonly<ItemNoteInput>): string {
  return [
    "---",
    `id: ${String(input.id)}`,
    ...(input.title === null || input.title.trim() === ""
      ? []
      : [`aliases: [${yamlScalar(input.title)}]`]),
    `source: ${yamlScalar(input.source)}`,
    `url: ${yamlScalar(input.url)}`,
    `author: ${yamlScalar(input.author)}`,
    `community: ${yamlScalar(communityOf({ ...input, originalUrl: input.url }))}`,
    `posted: ${moment(input.postedAt)}`,
    `saved: ${moment(input.savedAt)}`,
    `fetched: ${moment(input.fetchedAt)}`,
    `topic: ${yamlScalar(input.topic)}`,
    `tags: [${input.tags.map((tag) => yamlScalar(tag)).join(", ")}]`,
    "---",
  ].join("\n");
}

function quotedLines(text: string): Array<string> {
  return splitLines(text).map((line) => (line === "" ? ">" : `> ${line}`));
}

function highlightLines({ exact, note, found }: Readonly<NoteHighlight>): Array<string> {
  return [
    ...quotedLines(plainMarkdownWithAddresses(exact)),
    ...(found ? [] : ["", `*${NOT_FOUND}*`]),
    ...(note === null ? [] : ["", plainMarkdownWithAddresses(note)]),
  ];
}

function listLines(text: string): Array<string> {
  return splitLines(plainMarkdownWithAddresses(text)).map((line, at) =>
    at === 0 ? `- ${line}` : `  ${line}`,
  );
}

function section(heading: string, blocks: ReadonlyArray<ReadonlyArray<string>>): Array<string> {
  return blocks.length === 0
    ? []
    : [`## ${heading}`, "", ...blocks.flatMap((lines) => [...lines, ""])];
}

function listSection(heading: string, lines: ReadonlyArray<string>): Array<string> {
  return section(heading, lines.length === 0 ? [] : [lines.flatMap((line) => listLines(line))]);
}

function markers(count: number): string {
  return Array.from({ length: count }, () => ">").join(" ");
}

function commentLines(
  node: Readonly<CommentNode>,
  source: Source,
  render: (body: string) => string,
): Array<string> {
  const marker = markers(node.depth + 1);
  const prefix = `${marker} `;

  if (node.kind !== "comment") {
    const reason = node.kind === "more" ? "more" : node.reason;

    return [`${prefix}*${CONTEXT_LABEL}: ${STUB_TEXTS[reason]}*`];
  }

  const handle = handleOf(source, node.author);

  return [
    ...(handle === "" ? [] : [`${prefix}**${plainMarkdown(handle)}**`, marker]),
    ...splitLines(render(node.body)).map((line) => (line === "" ? marker : prefix + line)),
  ];
}

function commentSection(
  nodes: ReadonlyArray<CommentNode>,
  source: Source,
  render: (body: string) => string,
): Array<string> {
  if (nodes.length === 0) return [];

  const lines = nodes.flatMap((node, at) => [
    ...(at === 0 ? [] : [markers(node.depth)]),
    ...commentLines(node, source, render),
  ]);

  return [`## ${COMMENTS_TITLE}`, "", ...lines, ""];
}

export type LinkOf = (image: string) => string | undefined;

export function itemNote(input: Readonly<ItemNoteInput>, linkOf: LinkOf): string {
  const postText = input.postText === null || input.postText.trim() === "" ? null : input.postText;

  const images = new Map(input.storedImages.map((key) => [key, linkOf(key)]));
  const render = (text: string) =>
    noteMarkdown(text, (url) => images.get(keyOfFileRoute(url) ?? ""));

  const body = [
    `# ${titleOf(input)}`,
    "",
    ...listSection(KEY_POINTS_LABEL, input.keyPoints),
    ...listSection(FROM_COMMENTS_LABEL, input.fromComments),
    ...section(HIGHLIGHTS_TITLE, input.highlights.map(highlightLines)),
    ...(input.note === null
      ? []
      : [`## ${NOTE_TITLE}`, "", plainMarkdownWithAddresses(input.note), ""]),
    ...(postText === null
      ? []
      : [`## ${SECTION_TITLES[input.kind]}`, "", render(postMarkdown(input.source, postText)), ""]),
    ...commentSection(input.comments, input.source, render),
  ];

  return `${frontMatter(input)}\n\n${body.join("\n").trimEnd()}\n`;
}

function sliced(slug: string): string {
  const points = Array.from(slug).slice(0, SLUG_CODE_POINTS);

  while (utf8Length(points.join("")) > SLUG_BYTES) points.pop();

  return points.join("").replaceAll(/(?<!-)-+$/gu, "");
}

function noteSlug(title: string | null): string {
  const lowered = (title ?? "")
    .toLowerCase()
    .replaceAll("i\u0307", "i")
    .replaceAll(/(?:[^\p{L}\p{N}\p{M}]|[\uFE0E\uFE0F\u20E3])+/gu, "-")
    .replaceAll(/^-+|(?<!-)-+$/gu, "");

  const slug = sliced(lowered);

  return slug === "" ? SLUG_FALLBACK : slug;
}

export function noteFileName(title: string | null): string {
  return `${NOTE_PREFIX}${noteSlug(title)}${NOTE_SUFFIX}`;
}
