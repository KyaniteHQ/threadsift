import { useCallback, useState } from "react";

interface Revisions {
  readonly id: number;
  readonly listed: number;
  readonly read: number;
  readonly own: number | null;
}

function listedAt(held: Revisions, id: number, revision: number, raised: number | null): Revisions {
  if (held.id !== id) return { id, listed: revision, read: revision, own: null };

  if (held.listed === revision) return held;

  return {
    ...held,
    listed: revision,
    read: revision === held.own || revision === raised ? held.read : revision,
  };
}

export function useReadRevision(id: number, revision: number, raised: number | null) {
  const [held, setHeld] = useState<Revisions>({ id, listed: revision, read: revision, own: null });
  const now = listedAt(held, id, revision, raised);

  if (now !== held) setHeld(now);

  const adopt = useCallback(
    (own: number): void => {
      setHeld((was) => (was.id === id ? { ...was, own } : was));
    },
    [id],
  );

  return { read: now.read, adopt };
}
