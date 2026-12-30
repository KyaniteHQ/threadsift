export interface NoteWrites {
  readonly track: (id: number, write: Promise<unknown>) => void;
  readonly quiet: (id: number) => Promise<void>;
}

async function settled(...writes: ReadonlyArray<Promise<unknown>>): Promise<void> {
  await Promise.allSettled(writes);
}

export function createNoteWrites(): NoteWrites {
  const writes = new Map<number, Promise<void>>();

  const quiet = async (id: number): Promise<void> => {
    await writes.get(id);
  };

  return {
    track: (id, write) => {
      writes.set(id, settled(quiet(id), write));
    },
    quiet,
  };
}
