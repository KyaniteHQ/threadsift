const WALL_LETTERS = 2500;

const SUSPECT_LETTERS = 1500;

const WALL_TITLES = [
  /^(?:just a moment|attention required|one moment, please|checking your browser|security check|vercel security checkpoint|robot check|bot verification|client challenge|human verification|pardon our interruption|ddos-guard|are you (?:a robot|human)|verify(?:ing)? (?:that )?you are (?:a )?human)/u,
  /^(?:access (?:to this page has been )?denied|403 forbidden|429 too many requests|too many requests)(?:$|\s*[|·–—:!.-])/u,
  /^(?:log ?in|sign ?in|sign ?up|giriş yap|oturum aç)(?:$|\s*[|·–—:-]|\s(?:to|on)\s)/u,
];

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

export type PageLook = "article" | "suspect" | "wall";

function withoutTargets(markdown: string): string {
  return markdown.replaceAll(/\]\([^()\s]*/gu, "");
}

export function textSize(markdown: string): number {
  return withoutTargets(markdown).match(/[\p{L}\p{N}]/gu)?.length ?? 0;
}

export function wordCount(markdown: string): number {
  return withoutTargets(markdown).match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
}

function plainWords(text: string): string {
  return text
    .replaceAll("’", "'")
    .replaceAll("you're", "you are")
    .replaceAll(/[\s*_]+/gu, " ")
    .toLowerCase();
}

export function pageLook({ title, text }: Readonly<{ title: string; text: string }>): PageLook {
  const size = textSize(text);

  if (size >= WALL_LETTERS) return "article";

  const heading = plainWords(title).trim();

  if (WALL_TITLES.some((wall) => wall.test(heading))) return "wall";

  if (size >= SUSPECT_LETTERS) return "article";

  const words = plainWords(text);

  return SUSPECT_PHRASES.some((phrase) => words.includes(phrase)) ? "suspect" : "article";
}
