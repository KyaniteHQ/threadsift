import { MAIN_PAGES, pageAt } from "../base/pages.ts";
import type { NamedPage } from "../base/pages.ts";
import { PAGES_NAV_LABEL } from "../base/text.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { useShell } from "./shell-context.ts";

type Current = "page" | "true" | undefined;

export function useCurrentPage(): (page: NamedPage) => Current {
  const { path, screen } = useShell();

  return (page) => {
    if (page.path === path) return "page";

    return pageAt(page.path) === screen ? "true" : undefined;
  };
}

export function PrimaryNav({
  className,
  inert = false,
}: Readonly<{ className: string; inert?: boolean }>) {
  const currentOf = useCurrentPage();

  return (
    <nav className={className} aria-label={PAGES_NAV_LABEL} inert={inert}>
      <ul role="list">
        {MAIN_PAGES.map((page) => (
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
