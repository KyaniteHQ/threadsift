import { bestEffort } from "../../../core/kernel/failure-log.ts";
import type { FileStore } from "../../../core/kernel/file-store.ts";
import type { StoredRange } from "./export-zip.ts";

type Controller = ReadableStreamDefaultController<Uint8Array>;

async function opened(
  files: Pick<FileStore, "get">,
  { key, range }: StoredRange,
): Promise<ReadableStream<Uint8Array>> {
  const body = await files.get(key, range);

  if (body === null) throw new Error(`The export object ${key} is missing`);

  return body;
}

export function zipStream(
  files: Pick<FileStore, "get">,
  ranges: ReadonlyArray<StoredRange>,
  sending?: AbortSignal,
): ReadableStream<Uint8Array> {
  let next = 0;
  let cancelled = false;
  let current: ReadableStreamDefaultReader<Uint8Array> | null = null;

  const pull = async (controller: Readonly<Controller>): Promise<void> => {
    if (current === null) {
      const stored = ranges[next];

      if (stored === undefined) {
        controller.close();

        return;
      }

      const body = await opened(files, stored);

      if (cancelled) {
        await body.cancel();

        return;
      }

      next += 1;
      current = body.getReader();
    }

    const { done, value } = await current.read();

    if (done) {
      current = null;
      await pull(controller);

      return;
    }

    controller.enqueue(value);
  };

  const stop = async (reason?: unknown): Promise<void> => {
    cancelled = true;
    await current?.cancel(reason);
  };

  sending?.addEventListener("abort", () => {
    void bestEffort({ event: "export-object-not-closed", fields: {} }, stop);
  });

  return new ReadableStream<Uint8Array>({ pull, cancel: stop });
}
