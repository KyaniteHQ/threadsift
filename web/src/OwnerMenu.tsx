import { OwnerOnly } from "./database-context.ts";
import { Icon } from "./Icon.tsx";
import { Menu, MenuGroup, MenuLink, MenuPopup, MenuRule, MenuTrigger } from "./Menu.tsx";
import { OwnerMenuBody } from "./OwnerMenuBody.tsx";
import { useNavEntries } from "./PrimaryNav.tsx";
import type { Shell } from "./shell-context.ts";
import { INSTANCE_LABEL, MENU_LABEL, PAGES_NAV_LABEL } from "./text.ts";
import type { MenuState } from "./use-panel.ts";

function PageLinks({ shell }: Readonly<{ shell: Shell }>) {
  const pages = useNavEntries(shell.place, shell.path);

  return (
    <MenuGroup label={PAGES_NAV_LABEL} labelHidden>
      {pages.map(({ path, label, current }) => (
        <MenuLink key={path} to={path} current={current}>
          {label}
        </MenuLink>
      ))}
    </MenuGroup>
  );
}

export function OwnerMenu({
  shell,
  compact,
  menu,
}: Readonly<{ shell: Shell; compact: boolean; menu: MenuState }>) {
  return (
    <Menu open={menu.open} onOpenChange={menu.setOpen}>
      <MenuTrigger className="om-btn" label={compact ? MENU_LABEL : undefined}>
        <span className="om-label">{INSTANCE_LABEL}</span>
        <Icon name="chevron" className="ic ic-s om-chevron" />
        <Icon name="menu" className="ic ic-m om-menu" />
      </MenuTrigger>
      <MenuPopup>
        {compact ? <PageLinks shell={shell} /> : null}
        <OwnerOnly>
          {compact ? <MenuRule /> : null}
          <OwnerMenuBody shell={shell} />
        </OwnerOnly>
      </MenuPopup>
    </Menu>
  );
}
