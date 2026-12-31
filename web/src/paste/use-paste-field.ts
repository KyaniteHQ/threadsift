import { useCallback, useMemo, useState } from "react";
import type { Dispatch, DragEvent, SetStateAction } from "react";

import { linksOf } from "../../../src/core/contract/import-list.ts";
import type { NoticeKey } from "../base/text.ts";
import { useTicket } from "../base/use-ticket.ts";
import { isRunning } from "./shown.ts";
import type { SetShown } from "./shown.ts";

const WORD = /\S+/gu;

const NONE: ReadonlyArray<string> = [];

const textOf = (links: ReadonlyArray<string>): string => links.join("\n");

function linksTyped(value: string, picked: ReadonlyArray<string>): ReadonlyArray<string> {
  const exact = new Set(picked);
  const whole = value.match(WORD)?.filter((word) => exact.has(word)) ?? NONE;
  const others = linksOf(value.replaceAll(WORD, (word) => (exact.has(word) ? "" : word)));

  return [...new Set([...whole, ...others])];
}

type Fill = (text: string) => void;

export interface PasteInto {
  readonly clipboardData: Pick<DataTransfer, "getData">;
  readonly currentTarget: Pick<HTMLTextAreaElement, "selectionStart" | "selectionEnd">;
  readonly preventDefault: () => void;
}

interface FieldInputs {
  readonly value: string;
  readonly setValue: Dispatch<SetStateAction<string>>;
  readonly setShown: SetShown;
  readonly release: () => void;
  readonly focusField: () => void;
}

export function usePasteField({ value, setValue, setShown, release, focusField }: FieldInputs) {
  const [picked, setPicked] = useState(NONE);
  const ticket = useTicket();
  const links = useMemo(() => linksTyped(value, picked), [picked, value]);

  const change = useCallback(
    (next: string) => {
      ticket.take();
      setValue(next);
      setShown((current) => (isRunning(current) ? current : null));
      release();
    },
    [release, setShown, setValue, ticket],
  );

  const pick = useCallback((exact: ReadonlyArray<string>, fill: Fill) => {
    setPicked(exact);
    fill(textOf(exact));
  }, []);

  const join = useCallback(
    (event: PasteInto, fill: Fill) => {
      const { selectionStart, selectionEnd } = event.currentTarget;
      const pasted = linksOf(event.clipboardData.getData("text/plain").trim());
      const joins = selectionStart === selectionEnd && links.some((link) => picked.includes(link));

      if (pasted.length === 0 || !joins) return;

      event.preventDefault();
      pick([...new Set([...links, ...pasted])], fill);
    },
    [links, pick, picked],
  );

  const choose = useCallback(
    async (file: Readonly<Pick<File, "text">>, fill: Fill): Promise<void> => {
      const signal = ticket.take();
      const read = await file.text().catch(() => null);

      if (signal.aborted) return;

      const found = read === null ? NONE : linksOf(read);

      if (found.length > 0) {
        pick(found, fill);
      } else {
        const key: NoticeKey = read === null ? "unread-file" : "no-links";

        setShown({
          kind: "notice",
          key,
          origin: "field",
          target: { kind: "paste", url: "" },
        });
      }

      focusField();
    },
    [focusField, pick, setShown, ticket],
  );

  const drop = useCallback(
    (event: DragEvent, fill: Fill) => {
      const [file] = event.dataTransfer.files;

      if (file === undefined) return;

      event.preventDefault();
      void choose(file, fill);
    },
    [choose],
  );

  const settled = useCallback(
    (sent: ReadonlyArray<string>, notKept: ReadonlyArray<string>) => {
      setValue((current) => (current === textOf(sent) ? textOf(notKept) : current));
      release();
    },
    [release, setValue],
  );

  const takeLinks = useCallback(() => {
    setPicked(links);
    setValue(textOf(links));

    return links;
  }, [links, setValue]);

  return { links, change, join, choose, drop, settled, takeLinks };
}
