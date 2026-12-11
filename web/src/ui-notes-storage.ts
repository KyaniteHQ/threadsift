import { z } from "zod";

const RUN_KEY = "threadsift.ui-notes-run";

const SESSION_PREFIX = "agentation-session-";

const ANNOTATIONS_PREFIX = "feedback-annotations-";

const StoredSchema = z.array(z.looseObject({ id: z.string().optional() }));

function remainingNotes(
  key: string,
  stored: string,
  isClosed: (id: string) => boolean,
): string | null {
  try {
    return JSON.stringify(
      StoredSchema.parse(JSON.parse(stored))
        .filter(({ id }) => id === undefined || !isClosed(id))
        .map(({ _syncedTo, ...rest }) => rest),
    );
  } catch {
    console.warn(`The notes stored under ${key} did not parse, so they are not uploaded.`);

    return null;
  }
}

export function uploadAgainOnNewRun(run: string, closed: ReadonlyArray<string>): void {
  if (localStorage.getItem(RUN_KEY) === run) return;

  const closedIds = new Set(closed);

  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(SESSION_PREFIX)) {
      localStorage.removeItem(key);
    } else if (key.startsWith(ANNOTATIONS_PREFIX)) {
      const notes = remainingNotes(key, localStorage.getItem(key) ?? "", (id) => closedIds.has(id));

      if (notes !== null) localStorage.setItem(key, notes);
    }
  }

  localStorage.setItem(RUN_KEY, run);
}
