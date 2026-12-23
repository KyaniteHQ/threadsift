import { useVisitor } from "./database-context.ts";
import { InternalLink } from "./InternalLink.tsx";
import { MAIN_PAGES } from "./pages.ts";
import type { NamedPage } from "./pages.ts";
import { useShell } from "./shell-context.ts";
import { PAGES_NAV_LABEL } from "./text.ts";

type Current = "page" | "true" | undefined;

export function useCurrentPage(): (page: NamedPage) => Current {
  const { place, path } = useShell();

  return (page) => {
    if (page.path === path) return "page";

    return page.place !== null && page.place === place ? "true" : undefined;
  };
}

export function useShownPages(pages: ReadonlyArray<NamedPage>): ReadonlyArray<NamedPage> {
  const visitor = useVisitor();

  return pages.filter((page) => !visitor || !page.owner);
}

export function PrimaryNav({
  className,
  inert = false,
}: Readonly<{ className: string; inert?: boolean }>) {
  const pages = useShownPages(MAIN_PAGES);
  const currentOf = useCurrentPage();

  return (
    <nav className={className} aria-label={PAGES_NAV_LABEL} inert={inert}>
      <ul role="list">
        {pages.map((page) => (
          <li key={page.path}>
            <InternalLink className="mh-link" to={page.path} aria-current={currentOf(page)}>
              {page.label}
            </InternalLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
