import { prefixWithin, utf8Length } from "../../../core/contract/encoding.ts";
import { INLINE_TEXT_BYTES, X_QUOTES_MAX } from "../../../core/contract/limits.ts";
import { isImageLine, withImages } from "../../../core/contract/x-images.ts";
import {
  PART_SEPARATOR,
  QUOTE_MARK,
  QUOTES_NOT_SAVED_NOTE,
  quoteHeader,
} from "../../../core/contract/x-quote-block.ts";
import {
  judgementOn,
  photosRejectedOn,
  recipientsOmittedOn,
  rejectedPostIds,
} from "../../../core/contract/x-verdict.ts";
import type { Judged } from "../../../core/contract/x-verdict.ts";
import type { XPost, XQuoted, XThreadValue } from "../../../core/contract/x-wire.ts";
import { closedBlocks } from "../../../core/kernel/closed-blocks.ts";
import type { PlacedXPost } from "../../source/core/stored-thread.ts";
import { NOT_SAVED_NOTE, joinedAuthorThread, partText } from "./x-author-thread.ts";
import { partBytes, roomAfter, roomBefore } from "./x-inline-room.ts";

const LINE_BREAK = /\r\n|[\r\n\u2028\u2029]/u;

const CUT_NOTE = "The end of the post, author follow-up posts and quoted posts were not saved.";

const LINK_PART = /:\/\/|\]\(|www\./iu;

const TITLE_CHARACTERS = 120;

function isAddedLine(line: string): boolean {
  return (
    startsQuoted(line, 0, 0) ||
    line === notSavedLine(0) ||
    line === NOT_SAVED_NOTE ||
    line === CUT_NOTE
  );
}

function firstLineOf(text: string): string | null {
  const lines = text.split(LINE_BREAK).map((line) => line.trim());
  const photos = lines.filter((line) => isImageLine(line)).length;
  const first = lines.find((line) => line !== "" && !isImageLine(line));

  if (first === undefined) return photos > 0 ? null : "";

  return (photos > 0 && first.startsWith(QUOTE_MARK)) || isAddedLine(first) ? null : first;
}

export function postTitle(text: string, author: string): string | null {
  const first = firstLineOf(text);

  if (first === null) return `@${author}`;

  if (first === "") return null;

  const characters = Array.from(first);

  if (characters.length <= TITLE_CHARACTERS) return characters.join("");

  const head = characters.slice(0, TITLE_CHARACTERS + 1);
  const space = head.findLastIndex((character) => /\s/u.test(character));

  return head
    .slice(0, space > 0 ? space : TITLE_CHARACTERS)
    .join("")
    .trimEnd();
}

function prefixOf(depth: number): string {
  return `${QUOTE_MARK} `.repeat(depth + 1);
}

function quotedLine(depth: number, line: string): string {
  return line === "" ? prefixOf(depth).trimEnd() : `${prefixOf(depth)}${line}`;
}

const LONGEST_NOTE = `${quotedLine(X_QUOTES_MAX, "")}\n${quotedLine(X_QUOTES_MAX, QUOTES_NOT_SAVED_NOTE)}`;

function linesOf(quote: Readonly<XQuoted>, depth: number): Array<string> {
  const text = withImages(closedBlocks(quote.text.trimEnd()), quote.images);

  return [quoteHeader(quote), ...(text === "" ? [] : ["", ...text.split(LINE_BREAK)])].map((line) =>
    quotedLine(depth, line),
  );
}

export function startsQuoted(text: string, at: number, depth: number): boolean {
  return text.startsWith(`${prefixOf(depth)}[@`, at);
}

export function notSavedLine(depth: number): string {
  return quotedLine(depth, QUOTES_NOT_SAVED_NOTE);
}

interface Block {
  readonly text: string;
  readonly starts: ReadonlyArray<number>;
}

function blockOf(chain: ReadonlyArray<Readonly<XQuoted>>, notSaved: boolean): Block {
  const starts: Array<number> = [];
  const lines: Array<string> = [];
  let length = 0;

  const add = (added: ReadonlyArray<string>) => {
    for (const line of added) {
      lines.push(line);
      length += line.length + 1;
    }
  };

  chain.forEach((quote, depth) => {
    if (depth > 0) add([quotedLine(depth - 1, "")]);

    starts.push(length);
    add(linesOf(quote, depth));
  });

  if (notSaved) {
    add([
      ...(chain.length === 0 ? [] : [quotedLine(chain.length - 1, "")]),
      notSavedLine(chain.length),
    ]);
  }

  return { text: lines.join("\n"), starts };
}

export function leadingQuotes(
  quoted: ReadonlyArray<Readonly<XQuoted>>,
  judged: Judged,
): ReadonlyArray<Readonly<XQuoted>> {
  const stop = quoted.findIndex(({ id }) => judgementOn(judged, id) === "rejected");

  return stop === -1 ? quoted : quoted.slice(0, stop);
}

function fittingQuotes(
  leading: ReadonlyArray<Readonly<XQuoted>>,
  room: number,
): ReadonlyArray<Readonly<XQuoted>> {
  for (let count = leading.length; count > 0; count -= 1) {
    const chain = leading.slice(0, count);

    if (partBytes(blockOf(chain, false).text) <= room) return chain;
  }

  return [];
}

function omittedQuote(thread: Readonly<XThreadValue>, judged: Judged): boolean {
  const known = new Set([
    thread.post.id,
    ...thread.replies.map(({ id }) => id),
    ...thread.post.quoted.map(({ id }) => id),
  ]);

  return rejectedPostIds(judged).some((id) => !known.has(id));
}

function wordStart(text: string): number {
  let start = text.length;

  while (start > 0 && !/\s/u.test(text.charAt(start - 1))) start -= 1;

  return start;
}

function cutAt(text: string, bytes: number): string {
  const kept = prefixWithin(text, bytes);
  const start = wordStart(kept);
  const insideWord = kept !== text && start < kept.length && !/\s/u.test(text.charAt(kept.length));

  return insideWord && start > 0 && LINK_PART.test(kept.slice(start))
    ? kept.slice(0, start).trimEnd()
    : kept;
}

function leadWithin(post: Readonly<XPost>, bytes: number): string {
  let text = post.text.trim();
  let lead = partText({ text, images: post.images });

  while (text !== "" && utf8Length(lead) > bytes) {
    text = cutAt(text, utf8Length(text) - (utf8Length(lead) - bytes));
    lead = partText({ text, images: post.images });
  }

  return lead;
}

export interface JoinedPost {
  readonly thread: XThreadValue;
  readonly authorParts: number;
  readonly quotes: ReadonlyArray<Readonly<XQuoted>>;
  readonly posts: ReadonlyArray<PlacedXPost>;
}

function rootPost({ id, author, postedAt }: Readonly<XPost>, end: number): PlacedXPost {
  return { id, role: "post", author, postedAt, start: 0, end };
}

function withoutUnshownPhotos<Post extends Readonly<{ id: string; images: ReadonlyArray<string> }>>(
  post: Post,
  judged: Judged,
): Post {
  return photosRejectedOn(judged, post.id) ? { ...post, images: [] } : post;
}

function joinedWhole(
  thread: Readonly<XThreadValue>,
  keptReplies: Readonly<ReadonlySet<string>>,
  strict: Readonly<ReadonlySet<string>>,
  judged: Judged,
  gaps: number,
): JoinedPost {
  const { post } = thread;
  const root = partText(post);
  const leading = leadingQuotes(post.quoted, judged);
  const quotes = fittingQuotes(leading, roomAfter(root, LONGEST_NOTE));
  const notSaved = quotes.length < post.quoted.length || omittedQuote(thread, judged);
  const block = blockOf(quotes, notSaved);
  const text = block.text === "" ? root : `${root}${PART_SEPARATOR}${block.text}`;
  const blockStart = root.length + PART_SEPARATOR.length;

  const { followUps, ...author } = joinedAuthorThread(
    { ...thread, post: { ...post, text, quoted: [] } },
    keptReplies,
    strict,
    "join",
    gaps,
  );

  return {
    ...author,
    quotes,
    posts: [
      rootPost(post, root.length),
      ...quotes.map(({ id, author: handle, postedAt }, depth): PlacedXPost => ({
        id,
        role: "quoted",
        author: handle,
        postedAt,
        start: blockStart + (block.starts[depth] ?? 0),
        end: text.length,
      })),
      ...followUps,
    ],
  };
}

function joinedCut(
  thread: Readonly<XThreadValue>,
  keptReplies: Readonly<ReadonlySet<string>>,
  strict: Readonly<ReadonlySet<string>>,
): JoinedPost {
  const { post } = thread;
  const lead = leadWithin(post, roomBefore(CUT_NOTE));
  const text = `${lead}${PART_SEPARATOR}${CUT_NOTE}`;

  const { followUps: _followUps, ...author } = joinedAuthorThread(
    { ...thread, post: { ...post, text, quoted: [] } },
    keptReplies,
    strict,
    "leave-out",
    0,
  );

  return { ...author, quotes: [], posts: [rootPost(post, lead.length)] };
}

export function joinedPost(
  shown: Readonly<XThreadValue>,
  keptReplies: Readonly<ReadonlySet<string>>,
  judged: Judged,
  gaps = 0,
): JoinedPost {
  const thread: XThreadValue = {
    ...shown,
    post: {
      ...withoutUnshownPhotos(shown.post, judged),
      quoted: shown.post.quoted.map((quote) => withoutUnshownPhotos(quote, judged)),
    },
    replies: shown.replies.map((reply) => withoutUnshownPhotos(reply, judged)),
  };

  const strict = new Set([...keptReplies].filter((id) => !recipientsOmittedOn(judged, id)));
  const whole = joinedWhole(thread, keptReplies, strict, judged, gaps);
  const grew = whole.thread.post.text !== partText(thread.post);

  return grew && utf8Length(whole.thread.post.text) > INLINE_TEXT_BYTES
    ? joinedCut(thread, keptReplies, strict)
    : whole;
}
