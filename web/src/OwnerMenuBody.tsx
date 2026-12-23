import { useCallback, useState } from "react";

import { logOut } from "./access-api.ts";
import { SETTINGS } from "./access-text.ts";
import { Alert } from "./Alert.tsx";
import { MenuAction, MenuGroup, MenuLink, MenuRule } from "./Menu.tsx";
import { OWNER_ENTRIES } from "./owner-entries.ts";
import type { OwnerEntry } from "./owner-entries.ts";
import { pathOf, sectionOf } from "./routing.ts";
import type { Shell } from "./shell-context.ts";
import { signedInLine } from "./text.ts";
import { revealSectionAfterRender } from "./use-hash-target.ts";

function Entry({ entry, path }: Readonly<{ entry: OwnerEntry; path: string }>) {
  const section = sectionOf(entry.path);
  const here = pathOf(entry.path) === path;

  const reveal = useCallback(() => {
    if (here && section !== "") revealSectionAfterRender(section);
  }, [here, section]);

  return (
    <MenuLink
      to={entry.path}
      current={here && section === "" ? "page" : undefined}
      afterFollow={reveal}
    >
      {entry.label}
    </MenuLink>
  );
}

function SignOut({ signedOut }: Readonly<{ signedOut: () => void }>) {
  const [failed, setFailed] = useState(false);

  const press = useCallback(() => {
    setFailed(false);
    logOut().then(signedOut, () => {
      setFailed(true);
    });
  }, [signedOut]);

  return (
    <>
      <MenuAction run={press} staysOpen>
        {SETTINGS.signOut}
      </MenuAction>
      <div className="px-s4">
        <Alert text={failed ? SETTINGS.signOutFailed : null} />
      </div>
    </>
  );
}

export function OwnerMenuBody({ shell }: Readonly<{ shell: Shell }>) {
  return (
    <>
      <MenuGroup label={signedInLine(window.location.host)}>
        {OWNER_ENTRIES.map((entry) => (
          <Entry key={entry.path} entry={entry} path={shell.path} />
        ))}
      </MenuGroup>
      <MenuRule />
      <SignOut signedOut={shell.signedOut} />
    </>
  );
}
