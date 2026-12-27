import { webUrlOf } from "../../../core/contract/addresses.ts";
import { embedLinkOf } from "../../../core/contract/article-embed-links.ts";
import type { EmbedLink } from "../../../core/contract/article-embed-links.ts";
import { digestOf } from "../../../core/contract/encoding.ts";
import { fileRouteOf, imageKey } from "../../../core/contract/file-keys.ts";
import { collapsed } from "../../../core/contract/format.ts";
import { ITEM_IMAGES_MAX, fits } from "../../../core/contract/image-rules.ts";
import { imageSize } from "../../../core/contract/image-size.ts";
import { IMAGE_EXTENSIONS } from "../../../core/contract/image-type.ts";
import type { SyncCrypto } from "../../../core/contract/sync-crypto.ts";
import type { FileStore } from "../../../core/kernel/file-store.ts";
import { altText, inlineImage, rewriteImages } from "../../../core/kernel/markdown-images.ts";
import type { Edit, MarkdownImage } from "../../../core/kernel/markdown-images.ts";
import type { Network } from "../../../core/kernel/network.ts";
import type { MediaRole } from "../../../core/schema/media-tables.ts";
import type { MediaRow } from "../../../core/schema/schema.ts";
import { decoded, downloaded } from "./image-download.ts";
import type { Downloaded } from "./image-download.ts";

const MAX_VIDEOS = 20;
const IMAGE_WIDTH = 2;
const ALT_MAX = 300;

export type MediaRowValue = Readonly<Omit<MediaRow, "id" | "itemId">>;

const NO_DETAILS = {
  role: "photo",
  alt: "",
  width: null,
  height: null,
  finalUrl: null,
  reason: null,
  fileKey: null,
  contentType: null,
  size: null,
} as const;

interface MediaPlan {
  readonly postText: string;
  readonly edits: ReadonlyArray<Edit>;
  readonly rows: ReadonlyArray<MediaRowValue>;
  readonly written: ReadonlyArray<string>;
}

export interface ImageRules {
  readonly stopAt: (address: string) => boolean;
  readonly unsaved: string | null;
}

interface ArticleMedia {
  readonly postText: string;
  readonly videos: ReadonlyArray<string>;
  readonly pictures?: ReadonlyArray<string>;
  readonly images: ReadonlyArray<MarkdownImage>;
  readonly url: string;
  readonly rules: ImageRules;
}

export type SavedImages = ReadonlyMap<string, MediaRowValue>;

interface ImageSink {
  readonly network: Network;
  readonly files: FileStore;
  readonly crypto: SyncCrypto;
  readonly savedImages: () => Promise<SavedImages>;
}

type Source =
  | { readonly id: string; readonly kind: "remote"; readonly url: string }
  | { readonly id: string; readonly kind: "inline"; readonly dataUrl: string };

type Classified =
  | { readonly kind: "embed"; readonly link: EmbedLink }
  | { readonly kind: "alt" }
  | { readonly kind: "leave" }
  | { readonly kind: "source"; readonly source: Source; readonly alt: string };

interface Candidate {
  readonly source: Source;
  readonly role: MediaRole;
  readonly position: number;
  readonly alt: string;
}

function plainAlt(alt: string): string {
  return Array.from(collapsed(alt)).slice(0, ALT_MAX).join("");
}

function remoteOf(address: string, base: string, alt: string): Classified {
  const url = webUrlOf(address, base);

  if (url === null) return { kind: "alt" };

  url.hash = "";

  return fits(url.href)
    ? { kind: "source", source: { id: url.href, kind: "remote", url: url.href }, alt }
    : { kind: "leave" };
}

function classify({ destination, alt }: Readonly<MarkdownImage>, base: string): Classified {
  const address = destination.trim();

  if (address === "" || address.startsWith("#")) return { kind: "alt" };

  if (/^data:/iu.test(address)) {
    return {
      kind: "source",
      source: { id: address, kind: "inline", dataUrl: address },
      alt,
    };
  }

  const embed = embedLinkOf(URL.parse(address, base)?.href ?? "");

  return embed === null ? remoteOf(address, base, alt) : { kind: "embed", link: embed };
}

function rowOf(
  crypto: SyncCrypto,
  { source, role, position, alt }: Readonly<Candidate>,
  fetched: Readonly<Downloaded>,
  fileKey: string | null,
): MediaRowValue | null {
  if (source.kind === "inline" && !fetched.ok) return null;

  const sourceUrl =
    source.kind === "remote" ? source.url : `inline:sha256:${digestOf(crypto, source.dataUrl)}`;

  const size = fetched.ok ? imageSize(fetched.bytes, fetched.type) : null;

  return fetched.ok
    ? {
        ...NO_DETAILS,
        kind: "image",
        role,
        sourceUrl,
        alt: plainAlt(alt),
        width: size?.width ?? null,
        height: size?.height ?? null,
        finalUrl: fetched.finalUrl,
        position,
        outcome: "stored",
        fileKey,
        contentType: fetched.type,
        size: fetched.bytes.length,
      }
    : {
        ...NO_DETAILS,
        kind: "image",
        role,
        sourceUrl,
        position,
        outcome: "failed",
        reason: fetched.reason,
      };
}

async function stored(
  sink: Readonly<ImageSink>,
  prefix: string,
  candidate: Readonly<Candidate>,
  stopAt: ImageRules["stopAt"],
  deadline: AbortSignal,
): Promise<MediaRowValue | null> {
  const { source } = candidate;

  const fetched =
    source.kind === "remote"
      ? await downloaded(sink.network, source.url, deadline, stopAt)
      : decoded(source.dataUrl);

  const key = fetched.ok
    ? imageKey(prefix, candidate.position, IMAGE_EXTENSIONS[fetched.type])
    : null;

  if (fetched.ok && key !== null) await sink.files.put(key, fetched.bytes);

  return rowOf(sink.crypto, candidate, fetched, key);
}

async function storeAll(
  candidates: ReadonlyArray<Candidate>,
  store: (candidate: Readonly<Candidate>) => Promise<MediaRowValue | null>,
): Promise<ReadonlyMap<string, MediaRowValue | null>> {
  const outcomes = new Map<string, MediaRowValue | null>();
  let next = 0;

  async function work(): Promise<void> {
    const candidate = candidates[next];
    next += 1;

    if (candidate === undefined) return;

    outcomes.set(candidate.source.id, await store(candidate));
    await work();
  }

  await Promise.all(Array.from({ length: IMAGE_WIDTH }, () => work()));

  return outcomes;
}

function isLostDownload(row: Readonly<MediaRowValue> | null): boolean {
  return row?.outcome === "failed" && row.reason !== "refused";
}

async function withSavedImages(
  sink: Readonly<ImageSink>,
  outcomes: ReadonlyMap<string, MediaRowValue | null>,
): Promise<ReadonlyMap<string, MediaRowValue | null>> {
  if (![...outcomes.values()].some((row) => isLostDownload(row))) return outcomes;

  const saved = await sink.savedImages();

  return new Map(
    [...outcomes].map(([id, row]) => {
      const kept = row !== null && isLostDownload(row) ? saved.get(row.sourceUrl) : undefined;

      return [
        id,
        row === null || kept === undefined
          ? row
          : { ...kept, role: row.role, position: row.position },
      ];
    }),
  );
}

function candidatesOf(
  classified: ReadonlyArray<Classified>,
  role: MediaRole,
  first: number,
): ReadonlyArray<Candidate> {
  const seen = new Set<string>();

  return classified.flatMap((entry) => {
    if (entry.kind !== "source" || seen.has(entry.source.id)) return [];

    seen.add(entry.source.id);

    return [{ source: entry.source, role, position: first + seen.size - 1, alt: entry.alt }];
  });
}

function embedMarkdown(image: Readonly<MarkdownImage>, { url }: Readonly<EmbedLink>): string {
  return `[${altText(image.alt === "" ? url : image.alt)}](<${url}>)`;
}

function replacementOf(
  image: Readonly<MarkdownImage>,
  entry: Readonly<Classified>,
  pathOf: (id: string) => string | null,
  unsaved: string | null,
): string | undefined {
  if (entry.kind === "embed") return embedMarkdown(image, entry.link);

  if (entry.kind === "alt") return altText(image.alt);

  if (entry.kind === "leave") return undefined;

  const path = pathOf(entry.source.id);

  if (path !== null) return inlineImage(image, path);

  if (entry.source.kind === "inline") return altText(image.alt);

  return unsaved === null ? undefined : altText(unsaved);
}

function linkedRow(sourceUrl: string, position: number): MediaRowValue {
  return { ...NO_DETAILS, kind: "video", sourceUrl, position, outcome: "linked" };
}

function videoRows(urls: ReadonlyArray<string>): ReadonlyArray<MediaRowValue> {
  return [...new Set(urls)]
    .filter((url) => fits(url))
    .slice(0, MAX_VIDEOS)
    .map((sourceUrl, position) => linkedRow(sourceUrl, position));
}

export async function prepareMedia(
  sink: Readonly<ImageSink>,
  prefix: string,
  article: Readonly<ArticleMedia>,
  deadline: AbortSignal,
): Promise<MediaPlan> {
  const { images } = article;
  const classified = images.map((image) => classify(image, article.url));

  const pictures = (article.pictures ?? []).map((address) => remoteOf(address, article.url, ""));
  const candidates = [
    ...candidatesOf(classified, "photo", 0).slice(0, ITEM_IMAGES_MAX),
    ...candidatesOf(pictures, "author-picture", ITEM_IMAGES_MAX),
  ];
  const attempted = await storeAll(candidates, (candidate) =>
    stored(sink, prefix, candidate, article.rules.stopAt, deadline),
  );
  const outcomes = await withSavedImages(sink, attempted);

  const pathOf = (id: string): string | null => {
    const key = outcomes.get(id)?.fileKey ?? null;

    return key === null ? null : fileRouteOf(key);
  };

  const edits: Array<Edit> = [];
  const embedded: Array<string> = [];

  images.forEach((image, at) => {
    const entry = classified[at];

    const text =
      entry === undefined ? undefined : replacementOf(image, entry, pathOf, article.rules.unsaved);

    if (text !== undefined) edits.push({ image, text });

    if (entry?.kind === "embed" && entry.link.video) embedded.push(entry.link.url);
  });

  const results = [...outcomes.values()].flatMap((row) => (row === null ? [] : [row]));

  return {
    postText: rewriteImages(article.postText, edits),
    edits,
    rows: [...results, ...videoRows([...article.videos, ...embedded])],
    written: [...attempted.values()].flatMap((row) =>
      row === null || row.fileKey === null ? [] : [row.fileKey],
    ),
  };
}
