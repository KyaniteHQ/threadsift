import { guardedFetch, loggedFailureOf } from "../../../core/kernel/fetch-guard.ts";
import type { Network } from "../../../core/kernel/network.ts";
import type { CodeDoubt } from "../../source/core/details.ts";

export const TEXT_BYTES = 512 * 1024;

export const TEXT_LINES = 20_000;

export const MARKDOWN_FILES: ReadonlySet<string> = new Set([
  "markdown",
  "md",
  "mdown",
  "mdwn",
  "mkd",
  "mkdn",
  "mkdown",
]);

export const DRAWN_FILES: ReadonlySet<string> = new Set([
  "adoc",
  "asc",
  "asciidoc",
  "creole",
  "ipynb",
  "litcoffee",
  "livemd",
  "mdx",
  "mediawiki",
  "org",
  "pod",
  "rdoc",
  "rest",
  "ronn",
  "rst",
  "svg",
  "textile",
  "wiki",
]);

const NAMED_LANGUAGES: ReadonlySet<string> = new Set(["dockerfile", "makefile"]);

const EXTENSION = /\.(?<extension>[a-z][a-z\d+]*)$/u;

export type TextRead =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "failed"; readonly doubt: CodeDoubt };

export function extensionOf(name: string): string {
  return EXTENSION.exec(name.toLowerCase())?.groups?.["extension"] ?? "";
}

export function languageOf(name: string): string {
  const lower = name.toLowerCase();

  return NAMED_LANGUAGES.has(lower) ? lower : extensionOf(lower);
}

const isReadable = (text: string): boolean =>
  text.trim() !== "" && !text.includes("\0") && !text.includes("\uFFFD");

export const failed = (doubt: CodeDoubt) => ({ kind: "failed", doubt }) as const;

export async function githubText(
  network: Network,
  address: string,
  rawOrigin: string,
  deadline: AbortSignal,
): Promise<TextRead> {
  const isRaw = (url: string): boolean => new URL(url).origin === rawOrigin;
  const outcome = await guardedFetch(
    network,
    address,
    { stopAt: (url) => !isRaw(url), dataMaxBytes: TEXT_BYTES },
    deadline,
  );

  if (outcome.kind !== "page") {
    loggedFailureOf(outcome);

    return failed("no-text");
  }

  const text = outcome.text.replaceAll(/\r\n?/gu, "\n").replace(/\n$/u, "");

  if (!isRaw(outcome.url) || !isReadable(text)) return failed("no-text");

  return outcome.cut || text.split("\n").length > TEXT_LINES
    ? failed("too-large")
    : { kind: "text", text };
}
