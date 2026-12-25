import { MENU_PAGES } from "../base/pages.ts";
import { MENU_LABEL } from "../base/text.ts";
import { OwnerOnly } from "../data/database-context.ts";
import { Icon } from "../kit/Icon.tsx";
import type { MenuState } from "../kit/use-panel.ts";
import { Menu, MenuLink, MenuPopup, MenuTrigger } from "./Menu.tsx";
import { menuNameWith, useWaitingProposals } from "./open-proposals.ts";
import { useCurrentPage, useShownPages } from "./PrimaryNav.tsx";
import { SignOut } from "./SignOut.tsx";

export function PagesMenu({ compact, menu }: Readonly<{ compact: boolean; menu: MenuState }>) {
  const waiting = useWaitingProposals();
  const pages = useShownPages(MENU_PAGES);
  const currentOf = useCurrentPage();
  const name = waiting === null ? MENU_LABEL : menuNameWith(waiting);

  return (
    <Menu open={menu.open} onOpenChange={menu.setOpen}>
      <MenuTrigger className="mh-menu" label={compact ? name : undefined}>
        <span className="mh-word">{MENU_LABEL}</span>
        <Icon name="menu" className="ic ic-m mh-lines" />
        {waiting === null ? null : <span className="mh-dot" />}
      </MenuTrigger>
      <MenuPopup>
        {pages.map((page) => (
          <MenuLink key={page.path} to={page.path} current={currentOf(page)}>
            {page.label}
          </MenuLink>
        ))}
        <OwnerOnly>
          <SignOut />
        </OwnerOnly>
      </MenuPopup>
    </Menu>
  );
}
