import { useId, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

import { Icon } from "./Icon.tsx";
import { usePasteSurface } from "./paste-surface.ts";
import { PasteAnnouncements } from "./PasteAnnouncements.tsx";
import { PasteCard } from "./PasteCard.tsx";
import { SwapButton } from "./SwapButton.tsx";
import { ADD_LABEL, INPUT_ERRORS, PASTE_LABEL, PASTE_PLACEHOLDER, SAVING_LABEL } from "./text.ts";
import { useEscape } from "./use-form.ts";
import { usePaste } from "./use-paste.ts";
import type { PasteOptions } from "./use-paste.ts";

function PasteForm({
  paste: { field, value, saving, change, submit },
  reasonId,
}: Readonly<{
  paste: Pick<ReturnType<typeof usePaste>, "field" | "value" | "saving" | "change" | "submit">;
  reasonId: string | undefined;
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
          aria-invalid={reasonId !== undefined}
          aria-details={reasonId}
          onChange={change}
        />
      </label>
      <SwapButton label={ADD_LABEL} busyLabel={SAVING_LABEL} busy={saving} />
    </form>
  );
}

export function PasteBox(props: PasteOptions) {
  const titleId = useId();
  const root = useRef<HTMLDivElement>(null);
  const { host, modal } = usePasteSurface(root);
  const paste = usePaste(props, host);
  const { shown, face, saving, close, dismiss, retry, openShown } = paste;

  useEscape(dismiss, root, shown !== null);

  useLayoutEffect(() => {
    if (
      face !== null &&
      face.actions !== "none" &&
      !saving &&
      document.activeElement?.parentElement === host
    ) {
      host.querySelector("button")?.focus();
    }
  }, [face, host, saving]);

  const card =
    shown === null || face === null ? null : (
      <PasteCard
        key={shown.seq}
        titleId={titleId}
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
        reasonId={shown?.kind === "notice" && INPUT_ERRORS.has(shown.key) ? titleId : undefined}
      />
      <PasteAnnouncements face={face} saving={saving} press={shown?.seq ?? 0} />
      {createPortal(card, host)}
    </div>
  );
}
