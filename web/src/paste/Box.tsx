import { useCallback, useId } from "react";
import type { ChangeEvent, ClipboardEvent, DragEvent, KeyboardEvent, SubmitEvent } from "react";

import { linksOf } from "../../../src/core/contract/import-list.ts";
import { SEARCH_MAX } from "../../../src/core/contract/item-contract.ts";
import { clearOnEscape } from "../base/clear-on-escape.ts";
import { plural } from "../base/plural.ts";
import { BOX, SAVING_LABEL } from "../base/text.ts";
import { OwnerOnly, useVisitor } from "../data/database-context.ts";
import { ICON_BUTTON_CLASS, MAIN_BUTTON_CLASS } from "../kit/button-class.ts";
import { Icon } from "../kit/Icon.tsx";
import { FileButton } from "./FileButton.tsx";
import type { Paste } from "./use-paste.ts";

const FIELD_CLASS =
  "block field-sizing-content max-h-[10.5rem] min-h-12 min-w-0 flex-1 resize-none self-stretch bg-transparent py-3 ps-4 pe-2 text-body leading-ui wrap-anywhere outline-none placeholder:text-muted placeholder:opacity-100 data-links:basis-full data-one:md:basis-0";

const FRAME_CLASS =
  "flex flex-wrap items-end justify-end rounded-ctl border border-edge bg-surface focus-within:border-text focus-within:outline-1 focus-within:outline-text";

export interface Search {
  readonly text: string;
  readonly change: (text: string) => void;
  readonly submit: () => void;
}

function allowFile(event: DragEvent): void {
  if (event.dataTransfer.types.includes("Files")) event.preventDefault();
}

function endsWord({
  key,
  shiftKey,
  nativeEvent,
}: Readonly<Pick<KeyboardEvent, "key" | "shiftKey">> &
  Readonly<{ nativeEvent: Pick<globalThis.KeyboardEvent, "isComposing"> }>): boolean {
  return key === "Enter" && !shiftKey && !nativeEvent.isComposing;
}

function useBox({ change: paste, submit: save, links, value }: Paste, search: Search) {
  const visitor = useVisitor();
  const { change: find, submit: show } = search;
  const isSaving = links.length > 0;

  const type = useCallback(
    (text: string) => {
      const holdsLinks = !visitor && linksOf(text).length > 0;

      paste(holdsLinks ? text : "");
      find(holdsLinks ? "" : text.slice(0, SEARCH_MAX));
    },
    [find, paste, visitor],
  );

  const submit = useCallback(() => {
    if (isSaving) save();
    else show();
  }, [isSaving, save, show]);

  return { text: value === "" ? search.text : value, type, submit };
}

function SaveButton({ count, saving }: Readonly<{ count: number; saving: boolean }>) {
  return (
    <button
      type="submit"
      className={`${MAIN_BUTTON_CLASS} my-0.5 whitespace-nowrap`}
      aria-disabled={saving || undefined}
    >
      {saving ? SAVING_LABEL : plural(count, BOX.saveOne, BOX.saveMany)}
    </button>
  );
}

export function EmptyBox() {
  return (
    <div className={`${FRAME_CLASS} flex-1`}>
      <span className="min-h-12" />
    </div>
  );
}

export function Box({ paste, search }: Readonly<{ paste: Paste; search: Search }>) {
  const label = useVisitor() ? BOX.search : BOX.label;
  const { field, links, saving, choose, drop, join } = paste;
  const { text, type, submit } = useBox(paste, search);
  const id = useId();
  const count = links.length;

  const clear = useCallback(() => {
    type("");
    field.current?.focus();
  }, [field, type]);

  const pick = useCallback((file: File) => choose(file, type), [choose, type]);

  const land = useCallback(
    (event: DragEvent) => {
      drop(event, type);
    },
    [drop, type],
  );

  const insert = useCallback(
    (event: ClipboardEvent<HTMLTextAreaElement>) => {
      join(event, type);
    },
    [join, type],
  );

  const change = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => {
      type(event.target.value);
    },
    [type],
  );

  const press = useCallback(
    (event: KeyboardEvent<HTMLTextAreaElement>) => {
      clearOnEscape(event, clear);

      if (!endsWord(event)) return;

      event.preventDefault();
      submit();
    },
    [clear, submit],
  );

  const send = useCallback(
    (event: SubmitEvent<HTMLFormElement>) => {
      event.preventDefault();
      submit();
    },
    [submit],
  );

  return (
    <search className="min-w-0 flex-1">
      <form className={FRAME_CLASS} onSubmit={send}>
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <textarea
          ref={field}
          id={id}
          rows={1}
          className={FIELD_CLASS}
          data-links={count > 0 || undefined}
          data-one={count === 1 || undefined}
          data-box
          value={text}
          placeholder={label}
          enterKeyHint={count > 0 ? "send" : "search"}
          aria-describedby={`${id}-says`}
          aria-keyshortcuts="Control+K Meta+K"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onChange={change}
          onKeyDown={press}
          onPaste={insert}
          onDragOver={allowFile}
          onDrop={land}
        />
        <OwnerOnly>
          <span id={`${id}-says`} className="sr-only">
            {BOX.help}
          </span>
        </OwnerOnly>
        <span className="flex min-h-12 items-center pe-0.5">
          {text === "" ? (
            <>
              <kbd className="hidden px-2 font-ui text-label text-muted lg:inline">{BOX.keys}</kbd>
              <OwnerOnly>
                <FileButton locked={saving} choose={pick} />
              </OwnerOnly>
            </>
          ) : (
            <button
              type="button"
              className={ICON_BUTTON_CLASS}
              aria-label={BOX.clear}
              onClick={clear}
            >
              <Icon name="close" />
            </button>
          )}
          {count === 0 ? null : <SaveButton count={count} saving={saving} />}
        </span>
      </form>
    </search>
  );
}
