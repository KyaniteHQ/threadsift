import { VaultNoteFailure } from "../../../core/contract/vault-note-failure.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { readExactly } from "../../../core/kernel/capped.ts";
import type { VaultFile } from "../../../core/kernel/vault-target.ts";

async function* unlessAborted(
  body: AsyncIterable<Uint8Array>,
  signal: AbortSignal,
): AsyncGenerator<Uint8Array> {
  for await (const chunk of body) {
    signal.throwIfAborted();
    yield chunk;
  }
}

export type ReadableFile = Readonly<Exclude<VaultFile, { kind: "delete" }>>;

export async function vaultContent({
  ports,
  file,
  signal,
}: Readonly<{
  ports: JobPorts;
  file: ReadableFile;
  signal: AbortSignal;
}>): Promise<Uint8Array> {
  signal.throwIfAborted();
  if (file.kind === "memory") return file.bytes;
  const stream = file.location === null ? null : await ports.files.get(file.location);
  if (stream === null) throw new VaultNoteFailure("file-missing");
  const bytes = await readExactly(unlessAborted(stream, signal), file.size);
  if (bytes === null) throw new VaultNoteFailure("file-changed");
  return bytes;
}
