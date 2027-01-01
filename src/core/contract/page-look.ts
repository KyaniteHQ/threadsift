import { MIN_ARTICLE_WORDS } from "./limits.ts";
import { wordCount } from "./word-count.ts";

const WALL_LETTERS = 2500;

const SUSPECT_LETTERS = 1500;

const SITE_AFTER = String.raw`[\s.!?…]*(?:$|(?:[|·]|(?<=\s)[–—-]\s)\s*\S+(?:\s+\S+){0,3}$)`;

const WALL_TITLES = [
  "just a moment|attention required|one moment, please|security check|vercel security checkpoint|robot check|bot verification|client challenge|human verification|pardon our interruption|ddos-guard|are you (?:a robot|human)",
  String.raw`checking your browser(?: before accessing(?:\s+\S+){0,2})?`,
  "(?:please )?verify(?:ing)? (?:that )?you are (?:a )?human",
  "(?:making sure|checking) you are not a bot|javascript is disabled",
  "access (?:to this page has been )?denied|(?:403 )?forbidden|(?:429 )?too many requests",
  String.raw`(?:log ?in|sign ?in)(?: (?:to|on)(?: \S+){1,2})?|sign ?up|giriş yap|oturum aç`,
].map((titles) => new RegExp(`^(?:${titles})${SITE_AFTER}`, "u"));

const SUSPECT_PHRASES = [
  "verify you are human",
  "verify that you are human",
  "verify you are not a robot",
  "confirm you are not a robot",
  "confirm that you are not a robot",
  "checking your browser",
  "enable javascript and cookies to continue",
  "unusual traffic from your",
  "complete the security check",
  "press and hold the button",
  "subscribe to continue reading",
  "subscribe to keep reading",
  "subscribe to read",
  "to continue reading",
  "to keep reading",
  "to read the full",
  "to read the rest",
  "already a subscriber?",
  "already a member?",
  "for subscribers only",
  "for paid subscribers",
  "for paying subscribers",
  "is reserved for subscribers",
  "only available to subscribers",
  "log in to continue",
  "log in to read",
  "sign in to continue",
  "sign in to read",
  "robot olmadığınızı",
  "devamını okumak için",
] as const;

type PageLook = "article" | "cut" | "no-text" | "wall";

function withoutTargets(markdown: string): string {
  return markdown.replaceAll(/\]\([^()\s]*/gu, "");
}

export function textSize(markdown: string): number {
  let size = 0;

  for (const [run] of withoutTargets(markdown).matchAll(/[\p{L}\p{N}]+/gu)) size += run.length;

  return size;
}

export function markdownWords(markdown: string): number {
  return wordCount(withoutTargets(markdown).replaceAll(/[*_#>|`~[\]!-]+/gu, " "));
}

function plainWords(text: string): string {
  return text
    .toLowerCase()
    .replaceAll("i\u0307", "i")
    .replaceAll("’", "'")
    .replaceAll("you're", "you are")
    .replaceAll(/[\s*_]+/gu, " ");
}

export function asksForMore(text: string, size: number): boolean {
  if (size >= SUSPECT_LETTERS) return false;

  const plain = plainWords(text);

  return SUSPECT_PHRASES.some((phrase) => plain.includes(phrase));
}

export function pageLook({
  title,
  text,
  words,
}: Readonly<{ title: string; text: string; words: number }>): PageLook {
  const size = textSize(text);
  const heading = plainWords(title).trim();

  if (size < WALL_LETTERS && WALL_TITLES.some((wall) => wall.test(heading))) return "wall";

  const more = asksForMore(text, size);

  if (words < MIN_ARTICLE_WORDS) return more ? "wall" : "no-text";

  return more ? "cut" : "article";
}
