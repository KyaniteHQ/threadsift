import { fencedText } from "../../../core/contract/fenced-text.ts";
import { isInRepository, segmentsOf } from "../../../core/contract/links.ts";
import { guardedFetch } from "../../../core/kernel/fetch-guard.ts";
import type { FetchPolicy } from "../../../core/kernel/fetch-guard.ts";
import type { Network } from "../../../core/kernel/network.ts";

const RAW_ORIGIN = "https://raw.githubusercontent.com";

const CODE_FILE_BYTES = 512 * 1024;

const CODE_FILE_LINES = 30_000;

const FILE_SECTION = "blob";

const SHOWN_RENDERED: ReadonlySet<string> = new Set([
  "adoc",
  "asc",
  "asciidoc",
  "creole",
  "ipynb",
  "litcoffee",
  "markdown",
  "md",
  "mdown",
  "mdx",
  "mediawiki",
  "mkd",
  "mkdn",
  "org",
  "pod",
  "rdoc",
  "rst",
  "svg",
  "textile",
  "wiki",
]);

const NAMED_LANGUAGES: ReadonlySet<string> = new Set(["dockerfile", "makefile"]);

const EXTENSION = /\.(?<extension>[a-z][a-z\d+]*)$/u;

interface CodeFile {
  readonly rawAddress: string;
  readonly language: string;
}

const isRaw = (address: string): boolean => new URL(address).origin === RAW_ORIGIN;

const RAW_POLICY: FetchPolicy = {
  stopAt: (address) => !isRaw(address),
  dataMaxBytes: CODE_FILE_BYTES,
};

function codeFileAt(address: string): CodeFile | null {
  const url = new URL(address);
  const [owner = "", repository = "", section, ...path] = segmentsOf(url.pathname);
  const name = path.at(-1)?.toLowerCase() ?? "";

  if (!isInRepository(address) || section !== FILE_SECTION || path.length < 2) return null;

  const extension = EXTENSION.exec(name)?.groups?.["extension"] ?? "";

  if (SHOWN_RENDERED.has(extension) && url.searchParams.get("plain") !== "1") return null;

  return {
    rawAddress: `${url.origin}/${[owner, repository, "raw", ...path].join("/")}`,
    language: NAMED_LANGUAGES.has(name) ? name : extension,
  };
}

function isReadableCode(text: string): boolean {
  return (
    text.trim() !== "" &&
    !text.includes("\0") &&
    !text.includes("\uFFFD") &&
    text.split("\n").length <= CODE_FILE_LINES
  );
}

export async function codeOfGithubFile(
  network: Network,
  address: string,
  deadline: AbortSignal,
): Promise<string | null> {
  const file = codeFileAt(address);

  if (file === null) return null;

  const outcome = await guardedFetch(network, file.rawAddress, RAW_POLICY, deadline);

  if (outcome.kind !== "page" || outcome.cut || !isRaw(outcome.url)) return null;

  const text = outcome.text.replaceAll(/\r\n?/gu, "\n").replace(/\n$/u, "");

  return isReadableCode(text) ? fencedText(text, file.language) : null;
}
