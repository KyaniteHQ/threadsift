import { fencedText } from "../../../core/contract/fenced-text.ts";
import { isInRepository, segmentsOf } from "../../../core/contract/links.ts";
import type { Network } from "../../../core/kernel/network.ts";
import type { CodeRead } from "../../source/core/details.ts";
import { DRAWN_FILES, MARKDOWN_FILES, extensionOf, githubText, languageOf } from "./github-text.ts";

const RAW_ORIGIN = "https://raw.githubusercontent.com";

const FILE_SECTION = "blob";

interface CodeFile {
  readonly rawAddress: string;
  readonly language: string;
}

function codeFileAt(address: string): CodeFile | null {
  const url = new URL(address);
  const [owner = "", repository = "", section, ...path] = segmentsOf(url.pathname);
  const name = path.at(-1) ?? "";

  if (!isInRepository(address) || section !== FILE_SECTION || path.length < 2) return null;

  const extension = extensionOf(name);
  const isShownRendered = MARKDOWN_FILES.has(extension) || DRAWN_FILES.has(extension);

  if (isShownRendered && url.searchParams.get("plain") !== "1") return null;

  return {
    rawAddress: `${url.origin}/${[owner, repository, "raw", ...path].join("/")}`,
    language: languageOf(name),
  };
}

export async function codeOfGithubFile(
  network: Network,
  address: string,
  deadline: AbortSignal,
): Promise<CodeRead> {
  const file = codeFileAt(address);

  if (file === null) return { kind: "no-code" };

  const read = await githubText(network, file.rawAddress, RAW_ORIGIN, deadline);

  return read.kind === "failed"
    ? { ...read, form: "file" }
    : { kind: "code", form: "file", text: fencedText(read.text, file.language), images: [] };
}
