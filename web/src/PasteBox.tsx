import { useId, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

import { Icon } from "./Icon.tsx";
import { usePasteSurface } from "./paste-surface.ts";
import { PasteAnnouncements } from "./PasteAnnouncements.tsx";
import { PasteCard } from "./PasteCard.tsx";
import { SwapButton } from "./SwapButton.tsx";
import { ADD_LABEL, INPUT_ERRORS, PASTE_LABEL, PASTE_PLACEHOLDER, SAVING_LABEL } from "./text.ts";
import { useEscape } from "./use-form.ts";
import { type PasteOptions, usePaste } from "./use-paste.ts";

function PasteForm({
  paste: { field, value, saving, change, submit },
  describedBy,
  invalid,
}: Readonly<{
  paste: Pick<ReturnType<typeof usePaste>, "field" | "value" | "saving" | "change" | "submit">;
  describedBy: string | undefined;
  invalid: boolean;
}>) {
  const id = useId();

  return (
    <form className="paste-row" noValidate onSubmit={submit}>
      <label className="field" htmlFor={id}>
        <span className="vh">{PASTE_LABEL}</span>
        <Icon name="link" className="ic" />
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
          aria-invalid={invalid}
          aria-describedby={describedBy}
          onChange={change}
        />
      </label>
      <SwapButton label={ADD_LABEL} busyLabel={SAVING_LABEL} busy={saving} />
    </form>
  );
}

export function PasteBox(props: PasteOptions) {
  const root = useRef<HTMLDivElement>(null);
  const { host, modal } = usePasteSurface(root);
  const paste = usePaste(props, host);
  const { shown, face, saving, close, dismiss, retry, openShown } = paste;

  const cardId = useId();
  useEscape(dismiss, root, shown !== null);

  useLayoutEffect(() => {
    if (
      face !== null &&
      face.actions !== "none" &&
      !saving &&
      document.activeElement?.parentElement === host
    )
      host.querySelector("button")?.focus();
  }, [face, host, saving]);

  const card =
    shown === null || face === null ? null : (
      <PasteCard
        key={shown.seq}
        id={cardId}
        url={shown.kind === "item" ? shown.url : ""}
        face={face}
        saving={saving}
        modal={modal}
        close={close}
        dismiss={dismiss}
        retry={retry}
        open={openShown}
      />
    );

  return (
    <div ref={root} className="paste">
      <PasteForm
        paste={paste}
        describedBy={face === null ? undefined : cardId}
        invalid={shown?.kind === "notice" && INPUT_ERRORS.has(shown.key)}
      />
      <PasteAnnouncements face={face} saving={saving} />
      {createPortal(card, host)}
    </div>
  );
}
