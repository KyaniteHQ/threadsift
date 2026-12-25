import { CanonicalNumberTextSchema } from "../../../src/core/contract/canonical-number.ts";
import { READING_ITEM, readEntry, writeEntry } from "../data/database-storage.ts";

const SLOT = 1;

function stored(database: string): string | null {
  return readEntry(READING_ITEM, database, SLOT);
}

function storedWithMark(database: string, value: string): string | null {
  const [mark = 0] = crypto.getRandomValues(new Uint32Array(1));
  const marked = `${value}.${String(mark)}`;

  return writeEntry(READING_ITEM, database, SLOT, marked) ? marked : null;
}

function actionOf(value: string | null): string | null {
  return value?.split(".").slice(0, 2).join(".") ?? null;
}

export function rememberedItem(database: string): number | null {
  const id = CanonicalNumberTextSchema.safeParse(stored(database)?.split(".")[0]);

  return id.success ? id.data : null;
}

export interface Opening {
  readonly acted: () => void;
  readonly fitted: () => void;
}

export function openingOf(database: string, id: number): Opening {
  const before = actionOf(stored(database));
  const seen =
    before === null ||
    rememberedItem(database) === null ||
    storedWithMark(database, before) !== null;
  let own: string | null = null;

  return {
    acted: () => {
      if (own === null || stored(database) !== own) own = storedWithMark(database, String(id));
    },
    fitted: () => {
      if (seen && actionOf(stored(database)) === before) storedWithMark(database, String(id));
    },
  };
}
