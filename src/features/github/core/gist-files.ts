import { utf8Length } from "../../../core/contract/encoding.ts";
import { fencedText } from "../../../core/contract/fenced-text.ts";
import { collapsed } from "../../../core/contract/format.ts";
import { segmentsOf } from "../../../core/contract/links.ts";
import { closedBlocks } from "../../../core/kernel/closed-blocks.ts";
import type { Page } from "../../../core/kernel/fetch-guard.ts";
import { plainMarkdown } from "../../../core/kernel/markdown-escape.ts";
import { imagesIn, markdownTree } from "../../../core/kernel/markdown-images.ts";
import type { MarkdownImage } from "../../../core/kernel/markdown-images.ts";
import type { Network } from "../../../core/kernel/network.ts";
import type { CodeRead } from "../../source/core/details.ts";
import {
  DRAWN_FILES,
  MARKDOWN_FILES,
  TEXT_BYTES,
  TEXT_LINES,
  extensionOf,
  failed,
  githubText,
  languageOf,
} from "./github-text.ts";

const GIST_ORIGIN = "https://gist.github.com";

const RAW_ORIGIN = "https://gist.githubusercontent.com";

const FILES_MAX = 20;

const FILES_AT_ONCE = 5;

const GIST_ID = /^[\da-f]+$/u;
const ID_WITHOUT_OWNER = /^(?:\d+|[\da-f]{20,})$/u;

const REVISION = /^[\da-f]{40}$/u;

const FILE_BOX = /<div id="file-[^"]*" class="file[ "]/u;

const RAW_LINK = /<div class="file-actions[^"]*">\s*<a href="(?<link>[^"]+)"/u;

const PROXIED = /<img src="(?<shown>[^"]+)"[^>]*? data-canonical-src="(?<original>[^"]+)"/gu;

const PICTURES: ReadonlySet<string> = new Set([
  "avif",
  "bmp",
  "gif",
  "ico",
  "jpeg",
  "jpg",
  "pdf",
  "png",
  "webp",
]);

const DRAWN_IN_MARKDOWN = /<(?:img|picture|video)\b/iu;

interface GistFile {
  readonly name: string;
  readonly rawAddress: string;
}

interface NamedText extends GistFile {
  readonly text: string;
}

function gistPathOf(address: string): string | null {
  const url = new URL(address);
  const [owner, id, revision, ...rest] = segmentsOf(url.pathname);
  const isFiles =
    url.origin === GIST_ORIGIN &&
    owner !== undefined &&
    id !== undefined &&
    GIST_ID.test(id) &&
    (revision === undefined || REVISION.test(revision)) &&
    rest.length === 0;

  return isFiles ? `/${owner}/${id}/raw/`.toLowerCase() : null;
}

export function isGist(address: string): boolean {
  const { origin, pathname } = new URL(address);
  const [id = "", ...rest] = segmentsOf(pathname);
  const isWithoutOwner = origin === GIST_ORIGIN && ID_WITHOUT_OWNER.test(id) && rest.length === 0;

  return isWithoutOwner || gistPathOf(address) !== null;
}

function decodedName(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

const unescaped = (attribute: string): string =>
  attribute.replaceAll("&#39;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&");

function fileIn(box: string, gistPath: string): GistFile | null {
  const link = RAW_LINK.exec(box)?.groups?.["link"];
  const url = link === undefined ? null : URL.parse(unescaped(link), GIST_ORIGIN);
  const name = url === null ? undefined : segmentsOf(url.pathname).at(-1);

  if (url?.origin !== GIST_ORIGIN || name === undefined) return null;

  return url.pathname.toLowerCase().startsWith(gistPath)
    ? { name: decodedName(name), rawAddress: RAW_ORIGIN + url.pathname }
    : null;
}

const isMarkdown = ({ name }: GistFile): boolean => MARKDOWN_FILES.has(extensionOf(name));

function holdsDrawnTag({ text }: Readonly<NamedText>): boolean {
  return (
    DRAWN_IN_MARKDOWN.test(text) &&
    markdownTree(text).nodes.some(
      ({ type, value }) => type === "html" && DRAWN_IN_MARKDOWN.test(value ?? ""),
    )
  );
}

function shownAddresses(html: string): ReadonlyMap<string, string> {
  return new Map(
    Array.from(html.matchAll(PROXIED), ({ groups }) => [
      unescaped(groups?.["original"] ?? ""),
      unescaped(groups?.["shown"] ?? ""),
    ]),
  );
}

const isDrawn = ({ name }: GistFile): boolean =>
  DRAWN_FILES.has(extensionOf(name)) || PICTURES.has(extensionOf(name));

async function textsOf(
  network: Network,
  files: ReadonlyArray<GistFile>,
  deadline: AbortSignal,
  before: ReadonlyArray<NamedText> = [],
): Promise<ReadonlyArray<NamedText> | ReturnType<typeof failed>> {
  const group = files.slice(0, FILES_AT_ONCE);
  const rest = files.slice(FILES_AT_ONCE);
  const reads = await Promise.all(
    group.map(async (file) => ({
      file,
      read: await githubText(network, file.rawAddress, RAW_ORIGIN, deadline),
    })),
  );
  const texts = [...before];

  for (const { file, read } of reads) {
    if (read.kind === "failed") return read;

    texts.push({ ...file, text: read.text });
  }

  const bytes = texts.reduce((sum, { text }) => sum + utf8Length(text), 0);
  const lines = texts.reduce((sum, { text }) => sum + text.split("\n").length, 0);

  if (bytes > TEXT_BYTES || lines > TEXT_LINES) return failed("too-large");

  return rest.length === 0 ? texts : textsOf(network, rest, deadline, texts);
}

function joined(files: ReadonlyArray<NamedText>, shown: ReadonlyMap<string, string>) {
  const images: Array<MarkdownImage> = [];
  let text = "";

  for (const file of files) {
    if (files.length > 1) {
      text += `${text === "" ? "" : "\n"}## ${plainMarkdown(collapsed(file.name))}\n\n`;
    }

    if (isMarkdown(file)) {
      const from = text.length;
      const body = files.length > 1 ? closedBlocks(file.text) : file.text;

      for (const image of imagesIn(body)) {
        images.push({
          ...image,
          destination: shown.get(image.destination) ?? image.destination,
          start: from + image.start,
          end: from + image.end,
        });
      }

      text += `${body}\n`;
    } else {
      text += `${fencedText(file.text, languageOf(file.name))}\n`;
    }
  }

  return { text, images };
}

export async function filesOfGist(
  network: Network,
  page: Readonly<Page>,
  deadline: AbortSignal,
): Promise<CodeRead> {
  const gistPath = gistPathOf(page.url);

  if (gistPath === null) return { kind: "no-code" };
  if (page.cut) return { ...failed("too-large"), form: "gist" };

  const boxes = page.text.split(FILE_BOX).slice(1);
  const files = boxes.flatMap((box) => fileIn(box, gistPath) ?? []);

  if (boxes.length === 0 || files.length < boxes.length) {
    return { ...failed("no-text"), form: "gist" };
  }

  if (files.some((file) => isDrawn(file))) return { kind: "drawn", form: "gist" };
  if (files.length > FILES_MAX) return { ...failed("too-large"), form: "gist" };

  const texts = await textsOf(network, files, deadline);

  if ("kind" in texts) return { ...texts, form: "gist" };

  return texts.some((file) => isMarkdown(file) && holdsDrawnTag(file))
    ? { kind: "drawn", form: "gist" }
    : { kind: "code", form: "gist", ...joined(texts, shownAddresses(page.text)) };
}
