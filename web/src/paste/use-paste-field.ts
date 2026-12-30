import { useCallback, useRef } from "react";
import type { ClipboardEvent, Dispatch, DragEvent, SetStateAction } from "react";

import { WHOLE_LINK, linksOf } from "../../../src/core/contract/import-list.ts";
import type { NoticeKey } from "../base/text.ts";
import { useTicket } from "../base/use-ticket.ts";
import { isRunning } from "./shown.ts";
import type { SetShown } from "./shown.ts";

const LINE_END = /[\r\n]/u;

interface Picked {
  readonly text: string;
  readonly links: ReadonlyArray<string>;
}

function linksTyped(value: string, picked: Picked | null): ReadonlyArray<string> {
  if (picked?.text === value) return picked.links;

  const typed = value.trim();
  const links = linksOf(typed);

  return links.length > 1 || (links.length === 1 && !WHOLE_LINK.test(typed)) ? links : [typed];
}

const sameLinks = (left: ReadonlyArray<string>, right: ReadonlyArray<string>): boolean =>
  left.length === right.length && left.every((link, at) => link === right[at]);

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
  const picked = useRef<Picked | null>(null);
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
      const text = links.join(" ");

      picked.current = { text, links };
      edited(text);
    },
    [edited],
  );

  const pasteMany = useCallback(
    (event: ClipboardEvent<HTMLInputElement>) => {
      const text = event.clipboardData.getData("text/plain").trim();
      const links = linksOf(text);

      if (links.length === 0 || (links.length === 1 && !LINE_END.test(text))) return;

      const { selectionStart, selectionEnd, value: typed } = event.currentTarget;
      const replaces = selectionStart === 0 && selectionEnd === typed.length;
      const before = replaces ? [] : linksTyped(typed, picked.current);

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

  const cleared = useCallback(
    (links: ReadonlyArray<string>) => {
      const held = picked.current;

      if (held !== null && sameLinks(held.links, links)) picked.current = null;

      setValue((current) => (sameLinks(linksTyped(current, held), links) ? "" : current));
      release();
    },
    [release, setValue],
  );

  const typed = useCallback(() => linksTyped(value, picked.current), [value]);

  return { change, pasteMany, choose, drop, cleared, typed };
}
