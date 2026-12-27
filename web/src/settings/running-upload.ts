import type { Outcome } from "../kit/use-settings-action.ts";
import type { Progress } from "./restore-upload.ts";

export interface RunningUpload {
  readonly database: string;
  readonly id: number | null;
  readonly progress: Progress | null;
  readonly ended: Promise<Outcome | null>;
}

interface UploadReport {
  readonly follow: (id: number) => void;
  readonly progress: (progress: Progress) => void;
}

let running: RunningUpload | null = null;

const listeners = new Set<() => void>();

function publish(next: RunningUpload | null): void {
  running = next;
  for (const listener of listeners) listener();
}

export function runningUpload(): RunningUpload | null {
  return running;
}

export function watchUpload(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

export function keepUpload(
  database: string,
  send: (report: UploadReport) => Promise<Outcome | null>,
): Promise<Outcome | null> {
  const { promise, resolve } = Promise.withResolvers<Outcome | null>();
  const change = (part: Partial<Pick<RunningUpload, "id" | "progress">>): void => {
    if (running?.ended === promise) publish({ ...running, ...part });
  };

  publish({ database, id: null, progress: null, ended: promise });

  const sending = send({
    follow: (id) => {
      change({ id });
    },
    progress: (progress) => {
      change({ progress });
    },
  }).finally(() => {
    if (running?.ended === promise) publish(null);
  });

  resolve(sending);
  void promise.catch(() => null);

  return sending;
}
