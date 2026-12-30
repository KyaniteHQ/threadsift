export interface NoteWrites {
  readonly start: (id: number) => () => void;
  readonly quiet: (id: number) => Promise<void>;
}

interface Open {
  readonly ended: PromiseWithResolvers<void>;
  readonly count: number;
}

export function createNoteWrites(): NoteWrites {
  const writes = new Map<number, Open>();

  const end = (id: number): void => {
    const open = writes.get(id);

    if (open === undefined) return;

    if (open.count > 1) {
      writes.set(id, { ...open, count: open.count - 1 });
    } else {
      writes.delete(id);
      open.ended.resolve();
    }
  };

  return {
    start: (id) => {
      const { ended, count } = writes.get(id) ?? { ended: Promise.withResolvers(), count: 0 };

      writes.set(id, { ended, count: count + 1 });

      return () => {
        end(id);
      };
    },
    quiet: (id) => writes.get(id)?.ended.promise ?? Promise.resolve(),
  };
}
