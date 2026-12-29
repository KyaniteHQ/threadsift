import { MENU_PAGES } from "../base/pages.ts";
import { MENU_LABEL } from "../base/text.ts";
import { Icon } from "../kit/Icon.tsx";
import type { MenuState } from "../kit/use-panel.ts";
import { Menu, MenuLink, MenuPopup, MenuTrigger } from "./Menu.tsx";
import { useCurrentPage } from "./PrimaryNav.tsx";
import { SignOut } from "./SignOut.tsx";

export function PagesMenu({ menu }: Readonly<{ menu: MenuState }>) {
  const currentOf = useCurrentPage();

  return (
    <Menu open={menu.open} onOpenChange={menu.setOpen}>
      <MenuTrigger className="mh-menu" label={MENU_LABEL}>
        <span className="mh-word">{MENU_LABEL}</span>
        <Icon name="menu" className="ic ic-m mh-lines" />
      </MenuTrigger>
      <MenuPopup>
        {MENU_PAGES.map((page) => (
          <MenuLink key={page.path} to={page.path} current={currentOf(page)}>
            {page.label}
          </MenuLink>
        ))}
        <SignOut />
      </MenuPopup>
    </Menu>
  );
}
