import { useCallback, useEffect, useRef } from "react";

import { SwapButton } from "../kit/SwapButton.tsx";
import { useLibraryStore } from "../store/library-store.ts";
import type { ShownShelf } from "../store/shelf.ts";
import { SHELF_TEXT } from "./shelf-text.ts";

export function AnotherButton({ another }: Readonly<Pick<ShownShelf, "another">>) {
  const { shelf } = useLibraryStore();
  const end = useRef<HTMLParagraphElement>(null);
  const pressed = useRef(false);
  const press = useCallback(() => {
    pressed.current = true;
    shelf.another();
  }, [shelf]);

  useEffect(() => {
    if (another === "swapping") return;

    if (pressed.current && document.activeElement === document.body) {
      end.current?.focus({ preventScroll: true });
    }

    pressed.current = false;
  }, [another]);

  return another === "none" ? (
    <p ref={end} tabIndex={-1} className="shelf-end">
      {SHELF_TEXT.noOther}
    </p>
  ) : (
    <SwapButton
      type="button"
      tone="quiet"
      label={SHELF_TEXT.another}
      busyLabel={SHELF_TEXT.swapping}
      busy={another === "swapping"}
      onClick={press}
    />
  );
}
