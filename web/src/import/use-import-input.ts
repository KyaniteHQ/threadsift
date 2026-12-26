import { useCallback, useState } from "react";

import { useTicket } from "../base/use-ticket.ts";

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
  const ticket = useTicket();

  const edit = useCallback(
    (change: (current: LinksBox) => LinksBox) => {
      ticket.take();
      setFileFailed(false);
      setReading(false);
      setBox(change);
    },
    [ticket],
  );

  const finishLine = useCallback(() => {
    setBox(finished);
  }, []);

  const choose = useCallback(
    async (file: Readonly<Pick<File, "text">>): Promise<void> => {
      const signal = ticket.take();

      setFileFailed(false);
      setReading(true);

      try {
        const read = await file.text();

        if (!signal.aborted) setBox(boxOf(read));
      } catch {
        if (!signal.aborted) setFileFailed(true);
      }

      if (!signal.aborted) setReading(false);
    },
    [ticket],
  );

  const seal = useCallback(() => {
    ticket.take();
    setBox((current) => boxOf(current.text));
  }, [ticket]);

  return { box, fileFailed, reading, edit, finishLine, choose, seal };
}

export type ImportInput = Readonly<ReturnType<typeof useImportInput>>;
