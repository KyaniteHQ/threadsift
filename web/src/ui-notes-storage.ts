import { z } from "zod";

const RUN_KEY = "threadsift.ui-notes-run";

const SESSION_PREFIX = "agentation-session-";

const ANNOTATIONS_PREFIX = "feedback-annotations-";

const ClosedSchema = z.array(z.string());

const AnnotationSchema = z.record(z.string(), z.unknown());

const IdentifiedSchema = z.object({ id: z.string() });

const StoredSchema = z.array(z.unknown());

function closedIdsOf(closed: string): ReadonlyArray<string> {
  try {
    return ClosedSchema.parse(JSON.parse(closed));
  } catch {
    return [];
  }
}

function remainingNotes(stored: string, closedIds: ReadonlyArray<string>): string | null {
  try {
    const notes = StoredSchema.parse(JSON.parse(stored)).flatMap((entry) => {
      const identified = IdentifiedSchema.safeParse(entry);

      if (identified.success && closedIds.includes(identified.data.id)) return [];

      const annotation = AnnotationSchema.safeParse(entry);

      if (!annotation.success) return [entry];

      const { _syncedTo, ...rest } = annotation.data;

      return [rest];
    });

    return JSON.stringify(notes);
  } catch {
    return null;
  }
}

export function uploadAgainOnNewRun(run: string, closed: string): void {
  if (localStorage.getItem(RUN_KEY) === run) return;

  const closedIds = closedIdsOf(closed);

  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(SESSION_PREFIX)) {
      localStorage.removeItem(key);
    } else if (key.startsWith(ANNOTATIONS_PREFIX)) {
      const notes = remainingNotes(localStorage.getItem(key) ?? "", closedIds);

      if (notes !== null) localStorage.setItem(key, notes);
    }
  }

  localStorage.setItem(RUN_KEY, run);
}
