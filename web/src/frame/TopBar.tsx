import { useEffect } from "react";
import type { ReactNode } from "react";

import { LIBRARY_PATH } from "../base/address.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { Wordmark } from "../kit/Wordmark.tsx";
import { Box } from "../paste/Box.tsx";
import type { Search } from "../paste/Box.tsx";
import type { Paste } from "../paste/use-paste.ts";
import { GRID_CLASS, PAGE_CLASS } from "./layout-class.ts";
import { MainMenu } from "./MainMenu.tsx";
import { useShell } from "./shell-context.ts";

export function BarFrame({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <header className="sticky -top-12 z-10 bg-bg md:top-0">
      <div className={PAGE_CLASS}>
        <div
          className={`flex flex-wrap items-start gap-x-6 pb-2 md:flex-nowrap md:py-3 ${GRID_CLASS}`}
        >
          <InternalLink
            to={LIBRARY_PATH}
            className="inline-flex h-14 items-center font-display text-brand leading-none font-heading tracking-display no-underline md:h-12"
          >
            <Wordmark />
          </InternalLink>
          <div className="contents md:flex md:min-w-0 md:flex-1 md:items-start md:gap-6">
            <div className="order-3 flex w-full min-w-0 md:order-none md:flex-1">{children}</div>
            <div className="ms-auto flex h-14 items-center md:h-12">
              <MainMenu />
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}

export function TopBar({
  paste,
  search,
  covered = false,
}: Readonly<{ paste: Paste; search: Search; covered?: boolean }>) {
  const { wanted, reached } = useShell().searchKey;
  const { field } = paste;

  useEffect(() => {
    if (!wanted || covered) return;

    field.current?.focus();
    field.current?.select();
    reached();
  }, [covered, field, reached, wanted]);

  return (
    <BarFrame>
      <Box paste={paste} search={search} />
    </BarFrame>
  );
}
