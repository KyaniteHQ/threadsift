import { createListeners } from "../base/listeners.ts";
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

const listeners = createListeners();

export const watchUpload = listeners.subscribe;

function publish(next: RunningUpload | null): void {
  running = next;
  listeners.tell();
}

export function runningUpload(): RunningUpload | null {
  return running;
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
