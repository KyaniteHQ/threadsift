import { useCallback, useRef } from "react";
import type { Dispatch, DragEvent, SetStateAction } from "react";

import { linksOf } from "../../../src/core/contract/import-list.ts";
import type { NoticeKey } from "../base/text.ts";
import { useTicket } from "../base/use-ticket.ts";
import { isRunning } from "./shown.ts";
import type { SetShown } from "./shown.ts";

const LINE_END = /[\r\n]/u;

const SPACE = /\s+/u;

const textOf = (links: ReadonlyArray<string>): string => links.join(" ");

function linksTyped(value: string, picked: ReadonlyArray<string>): ReadonlyArray<string> {
  const exact = new Set(picked);
  const words = value.trim().split(SPACE);
  const others = linksOf(textOf(words.filter((word) => !exact.has(word))));
  const links = [...new Set([...words.filter((word) => exact.has(word)), ...others])];

  return links.length > 0 ? links : [value.trim()];
}

interface PasteInto {
  readonly clipboardData: Pick<DataTransfer, "getData">;
  readonly currentTarget: Pick<HTMLInputElement, "selectionStart" | "selectionEnd" | "value">;
  readonly preventDefault: () => void;
}

interface FieldInputs {
  readonly value: string;
  readonly setValue: Dispatch<SetStateAction<string>>;
  readonly setShown: SetShown;
  readonly numbered: () => number;
  readonly release: () => void;
  readonly focusField: () => void;
}

export function usePasteField({
  value,
  setValue,
  setShown,
  numbered,
  release,
  focusField,
}: FieldInputs) {
  const picked = useRef<ReadonlyArray<string>>([]);
  const ticket = useTicket();

  const edited = useCallback(
    (next: string) => {
      ticket.take();
      setValue(next);
      setShown((current) => (isRunning(current) ? current : null));
      release();
    },
    [release, setShown, setValue, ticket],
  );

  const change = useCallback(
    (event: Readonly<{ target: Readonly<{ value: string }> }>) => {
      edited(event.target.value);
    },
    [edited],
  );

  const fill = useCallback(
    (links: ReadonlyArray<string>) => {
      picked.current = links;
      edited(textOf(links));
    },
    [edited],
  );

  const pasteMany = useCallback(
    (event: PasteInto) => {
      const text = event.clipboardData.getData("text/plain").trim();
      const links = linksOf(text);

      const { selectionStart, selectionEnd, value: typed } = event.currentTarget;
      const replaces = selectionStart === 0 && selectionEnd === typed.length;
      const before = replaces ? [] : linksTyped(typed, picked.current);
      const joins =
        selectionStart === selectionEnd && before.some((link) => picked.current.includes(link));

      if (links.length === 0 || (links.length === 1 && !LINE_END.test(text) && !joins)) return;

      event.preventDefault();
      fill([...new Set([...before, ...links])].filter((link) => link !== ""));
    },
    [fill],
  );

  const choose = useCallback(
    async (file: Readonly<Pick<File, "text">>): Promise<void> => {
      const signal = ticket.take();
      const read = await file.text().catch(() => null);

      if (signal.aborted) return;

      const links = read === null ? [] : linksOf(read);
      const refuse = (key: NoticeKey): void => {
        const target = { kind: "paste", url: "" } as const;

        setShown({ kind: "notice", key, origin: "field", target, at: null, seq: numbered() });
      };

      if (links.length > 0) fill(links);
      else refuse(read === null ? "unread-file" : "no-links");

      focusField();
    },
    [fill, focusField, numbered, setShown, ticket],
  );

  const drop = useCallback(
    (event: DragEvent) => {
      const [file] = event.dataTransfer.files;

      if (file === undefined) return;

      event.preventDefault();
      void choose(file);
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
    const links = linksTyped(value, picked.current);

    picked.current = links;
    setValue(textOf(links));

    return links;
  }, [setValue, value]);

  return { change, pasteMany, choose, drop, settled, takeLinks };
}
