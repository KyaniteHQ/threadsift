import { VaultNoteFailure } from "../../../core/contract/vault-note-failure.ts";
import type { JobPorts } from "../../../core/kernel/job-outcome.ts";
import { readAgainOnce } from "../../../core/kernel/read-again.ts";
import { vaultFilePath, vaultNotePath } from "../../../core/kernel/vault-paths.ts";
import type { VaultSubject } from "../../../core/kernel/vault-subject.ts";
import { vaultFileSize } from "../../../core/kernel/vault-target.ts";
import type { VaultFile, VaultTarget } from "../../../core/kernel/vault-target.ts";
import type { ItemFilePlan } from "../../item-note/core/item-files.ts";
import { itemNote } from "../../item-note/core/item-note.ts";
import type { ItemPlanner } from "../../item-note/core/plan-source.ts";
import { itemWikiSections } from "./vault-markdown.ts";
import { vaultWikiContent } from "./vault-wiki.ts";

const TEXT = new TextEncoder();

export interface Reader {
  readonly ports: JobPorts;
  readonly target: VaultTarget;
  readonly signal: AbortSignal;
  readonly planOf: ItemPlanner;
}

interface SubjectFiles {
  readonly files: ReadonlyArray<VaultFile>;
  readonly oversized: ReadonlyArray<string>;
}

function withoutOversized(limit: number | null, files: ReadonlyArray<VaultFile>) {
  const oversized = limit === null ? [] : files.filter((file) => vaultFileSize(file) > limit);
  const omitted = new Set(oversized);

  return { kept: files.filter((file) => !omitted.has(file)), oversized };
}

function assetFiles({
  postText,
  stored,
}: Readonly<Pick<ItemFilePlan, "postText" | "stored">>): ReadonlyArray<VaultFile> {
  return [
    ...(postText === null
      ? []
      : [
          {
            path: vaultFilePath(postText.key),
            kind: "memory" as const,
            bytes: TEXT.encode(postText.text),
          },
        ]),
    ...stored.map(({ key, location, size }) => ({
      path: vaultFilePath(key),
      kind: "binary" as const,
      key,
      location,
      size,
    })),
  ];
}

async function itemFiles(reader: Reader, item: number): Promise<SubjectFiles> {
  reader.signal.throwIfAborted();
  const source = await readAgainOnce(
    () => reader.planOf(item),
    (read) => read?.files.kind === "missing",
    reader.signal,
  );
  reader.signal.throwIfAborted();
  if (source === null) return { files: [], oversized: [] };
  const { links, files: planned } = source;
  if (planned.kind !== "planned") throw new VaultNoteFailure("file-missing");
  const { skipAbove } = reader.target;
  const assets = withoutOversized(skipAbove, assetFiles(planned.plan));
  const omittedImages = assets.oversized.flatMap((file) =>
    file.kind === "binary" ? [file.key] : [],
  );
  const text = itemNote(planned.plan.note, { links: itemWikiSections(links), omittedImages });
  const page = withoutOversized(skipAbove, [
    {
      path: vaultNotePath({ kind: "item", item }),
      kind: "memory",
      bytes: TEXT.encode(text),
    },
  ]);

  return {
    files: [...assets.kept, ...page.kept],
    oversized: [...assets.oversized, ...page.oversized].map(({ path }) => path),
  };
}

export async function subjectFiles(reader: Reader, subject: VaultSubject): Promise<SubjectFiles> {
  if (subject.kind === "item") return itemFiles(reader, subject.item);

  const content = await vaultWikiContent(
    reader.ports.db,
    subject,
    reader.signal,
    reader.target.logMonths,
  );
  const path = vaultNotePath(subject);

  return {
    files: content.kind === "memory" ? [{ ...content, path }] : [],
    oversized: [],
  };
}
