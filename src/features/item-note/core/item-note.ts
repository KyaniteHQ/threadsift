import type { CommentNode } from "../../../core/contract/comment-view.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import { keyOfFileRoute } from "../../../core/contract/file-keys.ts";
import { collapsed, splitLines } from "../../../core/contract/format.ts";
import type { Kind, Source } from "../../../core/contract/item-contract.ts";
import {
  COMMENTS_TITLE,
  CONTEXT_LABEL,
  HIGHLIGHTS_TITLE,
  KEY_POINTS_LABEL,
  NOTE_TITLE,
  NOT_FOUND,
  SECTION_TITLES,
  STUB_TEXTS,
  SUMMARY_LABEL,
  UNTITLED,
  handleOf,
} from "../../../core/contract/reader-text.ts";
import { plainMarkdown, yamlScalar } from "../../../core/kernel/markdown-escape.ts";
import { noteMarkdown } from "./note-markdown.ts";

export const ITEM_NOTE_FORMAT = 1;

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
  readonly found: boolean;
}

export interface ItemNoteInput {
  readonly id: number;
  readonly source: Source;
  readonly kind: Kind;
  readonly url: string;
  readonly author: string | null;
  readonly community: string | null;
  readonly postedAt: number | null;
  readonly savedAt: number;
  readonly fetchedAt: number | null;
  readonly topic: string | null;
  readonly tags: ReadonlyArray<string>;
  readonly title: string | null;
  readonly summary: string | null;
  readonly keyPoints: ReadonlyArray<string>;
  readonly highlights: ReadonlyArray<NoteHighlight>;
  readonly note: string | null;
  readonly postText: string | null;
  readonly storedImages: ReadonlyArray<string>;
  readonly comments: ReadonlyArray<CommentNode>;
}

function titleOf({ title }: Readonly<Pick<ItemNoteInput, "title">>): string {
  const single = collapsed(title ?? "");

  return single === "" ? UNTITLED : plainMarkdown(single);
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
    `community: ${yamlScalar(input.community)}`,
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

function highlightLines({ exact, found }: Readonly<NoteHighlight>): Array<string> {
  return [...quotedLines(plainMarkdown(exact)), ...(found ? [] : ["", `*${NOT_FOUND}*`])];
}

function keyPointLines(point: string): Array<string> {
  return splitLines(plainMarkdown(point)).map((line, at) => (at === 0 ? `- ${line}` : `  ${line}`));
}

function section(heading: string, blocks: ReadonlyArray<ReadonlyArray<string>>): Array<string> {
  return blocks.length === 0
    ? []
    : [`## ${heading}`, "", ...blocks.flatMap((lines) => [...lines, ""])];
}

function markers(count: number): string {
  return Array.from({ length: count }, () => ">").join(" ");
}

function depthPrefix(depth: number): string {
  return `${markers(depth + 1)} `;
}

function commentLines(
  node: Readonly<CommentNode>,
  source: Source,
  render: (body: string) => string,
): Array<string> {
  const prefix = depthPrefix(node.depth);

  if (node.kind !== "comment") {
    const reason = node.kind === "more" ? "more" : node.reason;

    return [`${prefix}*${CONTEXT_LABEL}: ${STUB_TEXTS[reason]}*`];
  }

  const handle = handleOf(source, node.author);

  return [
    ...(handle === "" ? [] : [`${prefix}**${plainMarkdown(handle)}**`, markers(node.depth + 1)]),
    ...splitLines(render(node.body)).map((line) =>
      line === "" ? markers(node.depth + 1) : prefix + line,
    ),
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

interface ItemNoteOptions {
  readonly links: ReadonlyArray<string>;
  readonly omittedImages: ReadonlyArray<string>;
  readonly imageLinks?: Readonly<ReadonlyMap<string, string>>;
}

export function itemNote(
  input: Readonly<ItemNoteInput>,
  { links, omittedImages, imageLinks }: ItemNoteOptions,
): string {
  const postText = input.postText === null || input.postText.trim() === "" ? null : input.postText;

  const images = new Map(
    input.storedImages.map((key) => [
      key,
      omittedImages.includes(key) ? null : (imageLinks?.get(key) ?? key.split("/").at(-1)),
    ]),
  );
  const render = (text: string) =>
    noteMarkdown(text, (url) => images.get(keyOfFileRoute(url) ?? ""));

  const body = [
    `# ${titleOf(input)}`,
    "",
    ...links,
    ...(input.summary === null
      ? []
      : [`## ${SUMMARY_LABEL}`, "", plainMarkdown(input.summary), ""]),
    ...section(
      KEY_POINTS_LABEL,
      input.keyPoints.length === 0 ? [] : [input.keyPoints.flatMap(keyPointLines)],
    ),
    ...section(HIGHLIGHTS_TITLE, input.highlights.map(highlightLines)),
    ...(input.note === null ? [] : [`## ${NOTE_TITLE}`, "", plainMarkdown(input.note), ""]),
    ...(postText === null ? [] : [`## ${SECTION_TITLES[input.kind]}`, "", render(postText), ""]),
    ...commentSection(input.comments, input.source, render),
  ];

  return `${frontMatter(input)}\n\n${body.join("\n").trimEnd()}\n`;
}

function sliced(slug: string): string {
  const points = Array.from(slug).slice(0, SLUG_CODE_POINTS);

  while (utf8Length(points.join("")) > SLUG_BYTES) points.pop();

  return points.join("").replaceAll(/-+$/gu, "");
}

function noteSlug(title: string | null): string {
  const lowered = (title ?? "")
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, "-")
    .replaceAll(/^-+|-+$/gu, "");

  const slug = sliced(lowered);

  return slug === "" ? SLUG_FALLBACK : slug;
}

export function noteFileName(title: string | null): string {
  return `${NOTE_PREFIX}${noteSlug(title)}${NOTE_SUFFIX}`;
}
