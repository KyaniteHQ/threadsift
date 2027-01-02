import { fencedText } from "../../../core/contract/fenced-text.ts";
import { isInRepository, segmentsOf } from "../../../core/contract/links.ts";
import { guardedFetch, loggedFailureOf } from "../../../core/kernel/fetch-guard.ts";
import type { FetchPolicy } from "../../../core/kernel/fetch-guard.ts";
import type { Network } from "../../../core/kernel/network.ts";
import type { CodeDoubt } from "../../source/core/details.ts";

const RAW_ORIGIN = "https://raw.githubusercontent.com";

const CODE_FILE_BYTES = 512 * 1024;

const CODE_FILE_LINES = 20_000;

const FILE_SECTION = "blob";

const SHOWN_RENDERED: ReadonlySet<string> = new Set([
  "adoc",
  "asc",
  "asciidoc",
  "creole",
  "ipynb",
  "litcoffee",
  "livemd",
  "markdown",
  "md",
  "mdown",
  "mdwn",
  "mdx",
  "mediawiki",
  "mkd",
  "mkdn",
  "mkdown",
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

type CodeRead =
  | { readonly kind: "no-code" }
  | { readonly kind: "code"; readonly text: string }
  | { readonly kind: "failed"; readonly doubt: CodeDoubt };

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

const isReadable = (text: string): boolean =>
  text.trim() !== "" && !text.includes("\0") && !text.includes("\uFFFD");

const failed = (doubt: CodeDoubt): CodeRead => ({ kind: "failed", doubt });

export async function codeOfGithubFile(
  network: Network,
  address: string,
  deadline: AbortSignal,
): Promise<CodeRead> {
  const file = codeFileAt(address);

  if (file === null) return { kind: "no-code" };

  const outcome = await guardedFetch(network, file.rawAddress, RAW_POLICY, deadline);

  if (outcome.kind !== "page") {
    loggedFailureOf(outcome);

    return failed("no-text");
  }

  const text = outcome.text.replaceAll(/\r\n?/gu, "\n").replace(/\n$/u, "");

  if (!isRaw(outcome.url) || !isReadable(text)) return failed("no-text");

  if (outcome.cut || text.split("\n").length > CODE_FILE_LINES) return failed("too-large");

  return { kind: "code", text: fencedText(text, file.language) };
}
