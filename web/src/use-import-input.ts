import { useCallback, useEffect, useRef, useState } from "react";

export interface LinksBox {
  readonly text: string;
  readonly draftLine: number | null;
  readonly composing: string | null;
}

export function boxOf(text: string, draftLine: number | null = null): LinksBox {
  return { text, draftLine, composing: null };
}

function finished(box: LinksBox): LinksBox {
  return box.draftLine === null ? box : { ...box, draftLine: null };
}

export function useImportInput() {
  const [box, setBox] = useState(() => boxOf(""));
  const [fileFailed, setFileFailed] = useState(false);
  const [reading, setReading] = useState(false);
  const generation = useRef(0);

  useEffect(
    () => () => {
      generation.current += 1;
    },
    [],
  );

  const edit = useCallback((change: (current: LinksBox) => LinksBox) => {
    generation.current += 1;
    setFileFailed(false);
    setReading(false);
    setBox(change);
  }, []);

  const finishLine = useCallback(() => {
    setBox(finished);
  }, []);

  const choose = useCallback(async (file: Readonly<Pick<File, "text">>): Promise<void> => {
    generation.current += 1;

    const mine = generation.current;

    setFileFailed(false);
    setReading(true);

    try {
      const read = await file.text();

      if (generation.current === mine) setBox(boxOf(read));
    } catch {
      if (generation.current === mine) setFileFailed(true);
    }

    if (generation.current === mine) setReading(false);
  }, []);

  const seal = useCallback(() => {
    generation.current += 1;
    setBox((current) => boxOf(current.text));
  }, []);

  return { box, fileFailed, reading, edit, finishLine, choose, seal };
}

export type ImportInput = Readonly<ReturnType<typeof useImportInput>>;
