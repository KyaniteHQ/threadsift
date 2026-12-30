import { caseFold } from "../../../core/contract/case-folding.ts";
import { digestLineTexts } from "../../../core/contract/digest-schema.ts";
import type { DigestWords } from "../../../core/contract/digest-schema.ts";

const REPEATED_WORDS = 8;

const ADDRESS = /https?:\/\/\S+/giu;

const CJK = String.raw`\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}`;

const WORD = new RegExp(`[${CJK}]|[[\\p{L}\\p{M}\\p{N}]--[${CJK}]]+`, "gv");

function runsOf(text: string): ReadonlySet<string> {
  const words = caseFold(text.normalize("NFKC").replaceAll(ADDRESS, " address ")).match(WORD) ?? [];

  return new Set(
    words
      .slice(REPEATED_WORDS - 1)
      .map((_last, at) => words.slice(at, at + REPEATED_WORDS).join(" ")),
  );
}

export function repeatsRemoved(
  digests: ReadonlyArray<DigestWords>,
  {
    goneIds,
    gone,
    staying,
  }: Readonly<{
    goneIds: ReadonlySet<string>;
    gone: ReadonlyArray<string>;
    staying: ReadonlyArray<string>;
  }>,
): boolean {
  if (
    digests.some(({ fromComments }) => fromComments.some(({ comment }) => goneIds.has(comment)))
  ) {
    return true;
  }

  const removed = new Set(gone.flatMap((body) => Array.from(runsOf(body))));

  if (removed.size === 0) return false;

  const repeated = digests
    .flatMap((digest) => [digest.title, ...digestLineTexts(digest)])
    .flatMap((text) => Array.from(runsOf(text)))
    .filter((run) => removed.has(run));

  if (repeated.length === 0) return false;

  const still = new Set(staying.flatMap((body) => Array.from(runsOf(body))));

  return repeated.some((run) => !still.has(run));
}
