import { Dialog as Base } from "@base-ui/react/dialog";
import { useCallback, useState } from "react";
import type { ReactNode, RefObject } from "react";

import { SheetDialog } from "./Dialog.tsx";
import { FilterPanel } from "./Filters.tsx";
import type { Filtering } from "./Filters.tsx";
import { FILTER_DIALOG } from "./text.ts";

export function FilterDialog({
  filtering,
  topics,
  button,
  done = FILTER_DIALOG.done,
  children,
}: Readonly<{
  filtering: Filtering | null;
  topics: boolean;
  button: RefObject<HTMLButtonElement | null>;
  done?: string;
  children: ReactNode;
}>) {
  const [open, setOpen] = useState(false);

  const show = useCallback(() => {
    setOpen(true);
  }, []);

  return (
    <>
      <button
        ref={button}
        type="button"
        className="btn btn-quiet fl-open"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={show}
      >
        {FILTER_DIALOG.open}
      </button>
      <SheetDialog
        open={open}
        onOpenChange={setOpen}
        title={children === null ? FILTER_DIALOG.open : FILTER_DIALOG.title}
      >
        <div className="sheet-body">
          {children}
          {filtering === null ? null : <FilterPanel topics={topics} filtering={filtering} />}
        </div>
        <div className="sheet-foot">
          <Base.Close className="btn btn-acc">{done}</Base.Close>
        </div>
      </SheetDialog>
    </>
  );
}
