import { CanonicalNumberTextSchema } from "../../src/core/contract/canonical-number.ts";
import { READING_ITEM, readEntry, writeEntry } from "./database-storage.ts";

const SLOT = 1;

function stored(database: string): string | null {
  return readEntry(READING_ITEM, database, SLOT);
}

function remember(database: string, id: number): void {
  const [mark = 0] = crypto.getRandomValues(new Uint32Array(1));

  writeEntry(READING_ITEM, database, SLOT, `${String(id)}.${String(mark)}`);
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
  const noted = stored(database);

  return {
    acted: () => {
      remember(database, id);
    },
    fitted: () => {
      if (stored(database) === noted) remember(database, id);
    },
  };
}
