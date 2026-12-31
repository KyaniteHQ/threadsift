import { MENU_PAGES, pageAt } from "../base/pages.ts";
import { MENU_LABEL } from "../base/text.ts";
import { OwnerOnly, useVisitor } from "../data/database-context.ts";
import { Menu, MenuLine, MenuLink } from "./Menu.tsx";
import { useShell } from "./shell-context.ts";
import { SignOut } from "./SignOut.tsx";

export function MainMenu() {
  const { path, screen } = useShell();
  const visitor = useVisitor();

  return (
    <Menu label={MENU_LABEL}>
      {MENU_PAGES.filter(({ owner }) => !(owner && visitor)).map((page) => (
        <MenuLink
          key={page.path}
          to={page.path}
          current={
            pageAt(page.path) === screen ? (page.path === path ? "page" : "true") : undefined
          }
        >
          {page.label}
        </MenuLink>
      ))}
      <OwnerOnly>
        <MenuLine />
        <SignOut />
      </OwnerOnly>
    </Menu>
  );
}
