import type { ReactNode } from "react";

import { LIBRARY_PATH } from "../base/address.ts";
import { useRoute } from "../base/navigate-context.ts";
import { pageNameAt } from "../base/pages.ts";
import { PAGE_CLASS } from "../frame/layout-class.ts";
import { Icon } from "../kit/Icon.tsx";
import { BAR_LINK_CLASS } from "./reader-class.ts";

export function ReaderBar({
  close,
  children,
}: Readonly<{ close: () => void; children?: ReactNode }>) {
  const { back } = useRoute();

  return (
    <header className="sticky top-0 z-20 bg-topic text-on-topic">
      <div className={`${PAGE_CLASS} flex min-h-14 flex-wrap items-center gap-x-2 md:gap-x-5`}>
        <button
          type="button"
          className={`${BAR_LINK_CLASS} me-auto`}
          data-reader-back
          onClick={close}
        >
          <Icon name="back" />
          {pageNameAt(back ?? LIBRARY_PATH)}
        </button>
        {children}
      </div>
    </header>
  );
}
