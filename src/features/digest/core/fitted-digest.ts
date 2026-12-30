import { AI_INPUT_BYTES } from "../../../core/contract/ai-contract.ts";
import { codePointCount } from "../../../core/contract/code-points.ts";
import type { DigestLines, FromComment } from "../../../core/contract/digest-schema.ts";
import {
  DIGEST_FROM_COMMENTS_MAX,
  DIGEST_KEY_POINTS_MAX,
  DIGEST_LINE_CHARACTERS_MAX,
  SHORT_POST_CHARACTERS,
} from "../../../core/contract/digest-text.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";

export interface PostSize {
  readonly characters: number;
  readonly bytes: number;
}

export function postSize(text: string | null): PostSize {
  const held = (text ?? "").trim();

  return { characters: codePointCount(held), bytes: utf8Length(held) };
}

const BEYOND_THE_ROW: PostSize = { characters: AI_INPUT_BYTES, bytes: AI_INPUT_BYTES };

export function storedPostSize({
  postText,
  postTextKey,
}: Readonly<{ postText: string | null; postTextKey: string | null }>): PostSize {
  return postTextKey === null ? postSize(postText) : BEYOND_THE_ROW;
}

interface DigestedItem {
  readonly post: PostSize;
  readonly inReadingLanguage: boolean;
  readonly comments: ReadonlyMap<string, number>;
}

function isLine(text: string): boolean {
  return text !== "" && codePointCount(text) <= DIGEST_LINE_CHARACTERS_MAX;
}

function fittedPoints(
  points: ReadonlyArray<string>,
  { post, inReadingLanguage }: Readonly<DigestedItem>,
): ReadonlyArray<string> {
  if (post.bytes === 0 || (inReadingLanguage && post.characters < SHORT_POST_CHARACTERS)) return [];

  const lines = points
    .flatMap((point) => (isLine(point.trim()) ? [point.trim()] : []))
    .slice(0, DIGEST_KEY_POINTS_MAX);
  let used = 0;
  const over = lines.findIndex((line, at) => {
    used += utf8Length(line);

    return used >= post.bytes && (inReadingLanguage || at > 0);
  });

  return over === -1 ? lines : lines.slice(0, over);
}

function chosenComments(
  sent: ReadonlyArray<FromComment>,
  comments: ReadonlyMap<string, number>,
): ReadonlyArray<string> {
  const known = sent.flatMap(({ comment }) => (comments.has(comment) ? [comment] : []));

  return [...new Set(known)].slice(0, DIGEST_FROM_COMMENTS_MAX);
}

function lineAbout(
  comment: string,
  sent: ReadonlyArray<FromComment>,
  bytes: number,
): ReadonlyArray<FromComment> {
  return sent
    .flatMap((line) => (line.comment === comment ? [{ comment, text: line.text.trim() }] : []))
    .filter(({ text }) => isLine(text) && utf8Length(text) < bytes)
    .slice(0, 1);
}

export function fittedDigest(
  { keyPoints, fromComments }: DigestLines,
  item: Readonly<DigestedItem>,
): Readonly<{ chosen: ReadonlyArray<string>; lines: DigestLines }> {
  const chosen = chosenComments(fromComments, item.comments);

  return {
    chosen,
    lines: {
      keyPoints: fittedPoints(keyPoints, item),
      fromComments: chosen.flatMap((comment) =>
        lineAbout(comment, fromComments, item.comments.get(comment) ?? 0),
      ),
    },
  };
}
