import { z } from "zod";

const RUN_KEY = "threadsift.ui-notes-run";

const SESSION_PREFIX = "agentation-session-";

const ANNOTATIONS_PREFIX = "feedback-annotations-";

const StoredSchema = z.array(
  z.union([
    z.record(z.string(), z.unknown()).transform(({ _syncedTo, ...rest }) => rest),
    z.unknown(),
  ]),
);

function withoutSyncMarks(stored: string): string | null {
  try {
    return JSON.stringify(StoredSchema.parse(JSON.parse(stored)));
  } catch {
    return null;
  }
}

export function uploadAgainOnNewRun(run: string): void {
  if (localStorage.getItem(RUN_KEY) === run) return;

  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(SESSION_PREFIX)) {
      localStorage.removeItem(key);
    } else if (key.startsWith(ANNOTATIONS_PREFIX)) {
      const list = withoutSyncMarks(localStorage.getItem(key) ?? "");

      if (list !== null) localStorage.setItem(key, list);
    }
  }

  localStorage.setItem(RUN_KEY, run);
}
