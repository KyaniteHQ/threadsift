import { readFileSync } from "node:fs";
import { join } from "node:path";

const BOT = join(import.meta.dirname, "..", "bot");

const FENCE = /^( *)```(\S*)(?: (\S+))?\n([\s\S]*?)^\1```$/gmu;

interface Fence {
  readonly language: string;
  readonly label: string;
  readonly body: string;
}

interface BotFile {
  readonly path: string;
  readonly text: string;
}

export const botFile = (path: string): BotFile => ({
  path: join("bot", path),
  text: readFileSync(join(BOT, path), "utf8"),
});

export const SKILL_PATH = join("skills", "threadsift", "SKILL.md");

const SETUP_SKILL_PATH = join("skills", "threadsift-setup", "SKILL.md");

const ROUTINE_PATHS = [
  join("routines", "threadsift-webhook.md"),
  join("routines", "threadsift-bookmarks.md"),
];

export const DOC_PATHS = [
  SKILL_PATH,
  SETUP_SKILL_PATH,
  "README.md",
  "setup.md",
  "update.md",
  "profile.md",
  ...ROUTINE_PATHS,
];

export function fencesOf(text: string): ReadonlyArray<Fence> {
  return [...text.matchAll(FENCE)].map(([, , language = "", label = "", body = ""]) => ({
    language,
    label,
    body,
  }));
}

export function proseOf(text: string): string {
  return text.replaceAll(FENCE, "");
}

export function spansOf(prose: string): ReadonlyArray<string> {
  return [...prose.matchAll(/`([^`\n]+)`/gu)].map(([, span = ""]) => span);
}
