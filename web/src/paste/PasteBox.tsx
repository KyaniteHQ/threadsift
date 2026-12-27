import { useId, useRef } from "react";
import type { ComponentProps } from "react";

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
import { PasteAnnouncements } from "./PasteAnnouncements.tsx";
import { PasteCard } from "./PasteCard.tsx";
import type { usePaste } from "./use-paste.ts";
import { usePressed } from "./use-pressed.ts";

export type Paste = Readonly<ReturnType<typeof usePaste>>;

type PastePlace = "masthead" | "empty";

function PasteForm({
  paste: { field, value, saving, change, submit },
  place,
  reasonId,
}: Readonly<{ paste: Paste; place: PastePlace; reasonId: string | undefined }>) {
  const id = useId();

  return (
    <form className="lined paste-row" noValidate onSubmit={submit}>
      <label className="vh" htmlFor={id}>
        {PASTE_LABEL}
      </label>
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
      />
      <SwapButton
        label={place === "empty" ? EMPTY_LIST.add : ADD_LABEL}
        busyLabel={SAVING_LABEL}
        busy={saving}
        tone={place === "empty" ? "main" : "quiet"}
      />
    </form>
  );
}

export function PasteBox({
  paste,
  place,
}: Pick<ComponentProps<typeof PasteForm>, "paste" | "place">) {
  const titleId = useId();
  const root = useRef<HTMLDivElement>(null);
  const { value, shown, face, saving, close, dismiss, retry, openShown } = paste;

  const { pressed, press, leave } = usePressed();

  useEscape(dismiss, root, shown !== null);

  return (
    <div
      ref={root}
      className="paste"
      data-place={place}
      data-held={value !== "" || saving || undefined}
      data-pressed={pressed || undefined}
      onPointerDown={press}
      onBlur={leave}
    >
      <PasteForm
        paste={paste}
        place={place}
        reasonId={shown?.kind === "notice" && INPUT_ERRORS.has(shown.key) ? titleId : undefined}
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
        />
      )}
    </div>
  );
}
