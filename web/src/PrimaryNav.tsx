import { NOTHING } from "../../src/core/contract/nothing.ts";
import { useVisitor } from "./database-context.ts";
import { InternalLink } from "./InternalLink.tsx";
import { NAV } from "./pages.ts";
import type { NavPage } from "./pages.ts";
import { PAGES_NAV_LABEL } from "./text.ts";

function currentOf(
  page: Readonly<{ place: NavPage; path: string }>,
  place: NavPage | null,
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
}: Readonly<{ place: NavPage | null; path: string; className: string; onFollow?: () => void }>) {
  const visitor = useVisitor();
  const shown = NAV.filter((page) => !visitor || !page.owner);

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
