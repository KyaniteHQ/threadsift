import { NOTHING } from "../../src/core/contract/nothing.ts";
import { useDemoMode } from "./database-context.ts";
import { HIGHLIGHTS_PAGE } from "./highlights-page-text.ts";
import { INDEX_PAGE } from "./index-text.ts";
import { InternalLink } from "./InternalLink.tsx";
import { LOG_PAGE } from "./log-text.ts";
import { PROPOSALS_PAGE } from "./proposals-text.ts";
import {
  HIGHLIGHTS_PATH,
  INDEX_PATH,
  LIBRARY_PATH,
  LOG_PATH,
  PROPOSALS_PATH,
  TODAY_PATH,
  isOwnerOnlyPath,
} from "./routing.ts";
import type { Place } from "./shell-context.ts";
import { LIBRARY_LINK, PAGES_NAV_LABEL } from "./text.ts";
import { TODAY_PAGE } from "./today-text.ts";

const PAGES: ReadonlyArray<Readonly<{ place: Place; path: string; label: string }>> = [
  { place: "library", path: LIBRARY_PATH, label: LIBRARY_LINK },
  { place: "today", path: TODAY_PATH, label: TODAY_PAGE.masthead },
  { place: "index", path: INDEX_PATH, label: INDEX_PAGE.masthead },
  { place: "highlights", path: HIGHLIGHTS_PATH, label: HIGHLIGHTS_PAGE.masthead },
  { place: "proposals", path: PROPOSALS_PATH, label: PROPOSALS_PAGE.masthead },
  { place: "log", path: LOG_PATH, label: LOG_PAGE.masthead },
];

function currentOf(
  page: Readonly<{ place: Place; path: string }>,
  place: Place | null,
  path: string,
) {
  const kind = page.path === path ? "page" : "true";

  return page.place === place ? kind : undefined;
}

export function PrimaryNav({
  place,
  path,
  className,
  onFollow = NOTHING,
}: Readonly<{ place: Place | null; path: string; className: string; onFollow?: () => void }>) {
  const demo = useDemoMode();
  const shown = PAGES.filter((page) => !demo || !isOwnerOnlyPath(page.path));

  return (
    <nav className={className} aria-label={PAGES_NAV_LABEL}>
      <ul role="list">
        {shown.map((page) => (
          <li key={page.place}>
            <InternalLink
              className="nav-link"
              to={page.path}
              aria-current={currentOf(page, place, path)}
              data-focus-key={page.path}
              onFollow={onFollow}
            >
              {page.label}
            </InternalLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
