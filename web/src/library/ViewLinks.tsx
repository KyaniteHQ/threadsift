import { ITEM_VIEWS } from "../../../src/core/contract/item-contract.ts";
import type { ItemView } from "../../../src/core/contract/item-contract.ts";
import { LIBRARY_PATH, withFilters } from "../base/address.ts";
import { inView, viewOf } from "../base/filters.ts";
import type { Filters } from "../base/filters.ts";
import { OwnerOnly } from "../data/database-context.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { VIEWS_LABEL, VIEW_NAMES } from "../store/reading-text.ts";

export function ViewLink({
  filters,
  view,
  current,
  className,
  children,
}: Readonly<{
  filters: Filters;
  view: ItemView;
  current?: "page" | undefined;
  className: string;
  children: string;
}>) {
  return (
    <InternalLink
      className={className}
      to={withFilters(LIBRARY_PATH, inView(filters, view))}
      aria-current={current}
    >
      {children}
    </InternalLink>
  );
}

export function ViewLinks({ filters }: Readonly<{ filters: Filters }>) {
  const shown = viewOf(filters);

  return (
    <OwnerOnly>
      <nav className="views" aria-label={VIEWS_LABEL}>
        {ITEM_VIEWS.map((view) => (
          <ViewLink
            key={view}
            className="view-link"
            filters={filters}
            view={view}
            current={view === shown ? "page" : undefined}
          >
            {VIEW_NAMES[view]}
          </ViewLink>
        ))}
      </nav>
    </OwnerOnly>
  );
}
