import { useId, useRef } from "react";
import type { ComponentProps, DragEvent } from "react";

import {
  ADD_LABEL,
  EMPTY_LIST,
  INPUT_ERRORS,
  PASTE_LABEL,
  PASTE_PLACEHOLDER,
  SAVING_LABEL,
} from "../base/text.ts";
import { useEscape } from "../base/use-form.ts";
import { SwapButton } from "../kit/SwapButton.tsx";
import { FileButton } from "./FileButton.tsx";
import { PasteAnnouncements } from "./PasteAnnouncements.tsx";
import { PasteCard } from "./PasteCard.tsx";
import { isRunning } from "./shown.ts";
import type { usePaste } from "./use-paste.ts";
import { usePressed } from "./use-pressed.ts";

export type Paste = Readonly<ReturnType<typeof usePaste>>;

type PastePlace = "masthead" | "empty";

function PasteForm({
  paste: { field, value, saving, change, pasteMany, choose, submit },
  place,
  reasonId,
  press,
  tabbed,
}: Readonly<{
  paste: Paste;
  place: PastePlace;
  reasonId: string | undefined;
  press: () => void;
  tabbed: ReturnType<typeof usePressed>["tabbed"];
}>) {
  const id = useId();
  const file = <FileButton text={place === "empty"} locked={saving} choose={choose} />;

  return (
    <form className="lined paste-row" noValidate onSubmit={submit}>
      <label className="vh" htmlFor={id}>
        {PASTE_LABEL}
      </label>
      {place === "empty" ? null : file}
      <input
        ref={field}
        id={id}
        type="text"
        inputMode="url"
        enterKeyHint="go"
        autoComplete="off"
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        placeholder={PASTE_PLACEHOLDER}
        value={value}
        aria-invalid={reasonId !== undefined}
        aria-details={reasonId}
        onChange={change}
        onPaste={pasteMany}
        onClick={press}
        onKeyUp={tabbed}
      />
      <SwapButton
        label={place === "empty" ? EMPTY_LIST.add : ADD_LABEL}
        busyLabel={SAVING_LABEL}
        busy={saving}
        tone={place === "empty" ? "main" : "quiet"}
      />
      {place === "empty" ? file : null}
    </form>
  );
}

function allowFile(event: DragEvent): void {
  if (event.dataTransfer.types.includes("Files")) event.preventDefault();
}

const isFieldError = (shown: Paste["shown"]): boolean =>
  shown?.kind === "notice" && shown.origin !== "queue" && INPUT_ERRORS.has(shown.key);

export function PasteBox({
  paste,
  place,
}: Pick<ComponentProps<typeof PasteForm>, "paste" | "place">) {
  const titleId = useId();
  const root = useRef<HTMLDivElement>(null);
  const { value, shown, face, saving, drop, close, dismiss, retry, openShown, stop } = paste;

  const { pressed, press, tabbed, leave } = usePressed();

  useEscape(dismiss, root, shown !== null && !isRunning(shown));

  return (
    <div
      ref={root}
      className="paste"
      data-held={value !== "" || saving || undefined}
      data-pressed={pressed || undefined}
      onBlur={leave}
      onDragOver={allowFile}
      onDrop={drop}
    >
      <PasteForm
        paste={paste}
        place={place}
        reasonId={isFieldError(shown) ? titleId : undefined}
        press={press}
        tabbed={tabbed}
      />
      <PasteAnnouncements face={face} saving={saving} press={shown?.seq ?? 0} />
      {shown === null || face === null ? null : (
        <PasteCard
          key={shown.seq}
          titleId={titleId}
          url={shown.kind === "item" ? shown.url : ""}
          face={face}
          saving={saving}
          close={close}
          dismiss={dismiss}
          retry={retry}
          open={openShown}
          stop={stop}
        />
      )}
    </div>
  );
}
