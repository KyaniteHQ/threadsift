import { useVisitor } from "./database-context.ts";
import { InternalLink } from "./InternalLink.tsx";
import { NAV } from "./pages.ts";
import type { NavPage } from "./pages.ts";
import { PAGES_NAV_LABEL } from "./text.ts";

interface NavEntry {
  readonly path: string;
  readonly label: string;
  readonly current: "page" | "true" | undefined;
}

export function useNavEntries(place: NavPage | null, path: string): ReadonlyArray<NavEntry> {
  const visitor = useVisitor();

  return NAV.filter((page) => !visitor || !page.owner).map((page) => {
    const kind = page.path === path ? "page" : "true";

    return {
      path: page.path,
      label: page.label,
      current: page.place === place ? kind : undefined,
    };
  });
}

export function PrimaryNav({
  place,
  path,
  className,
}: Readonly<{ place: NavPage | null; path: string; className: string }>) {
  const entries = useNavEntries(place, path);

  return (
    <nav className={className} aria-label={PAGES_NAV_LABEL}>
      <ul role="list">
        {entries.map((entry) => (
          <li key={entry.path}>
            <InternalLink className="nav-link" to={entry.path} aria-current={entry.current}>
              {entry.label}
            </InternalLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
