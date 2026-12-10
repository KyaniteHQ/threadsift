import { useCallback, useState } from "react";

import { logOut } from "./access-api.ts";
import { SETTINGS } from "./access-text.ts";
import { Alert } from "./Alert.tsx";
import { InternalLink } from "./InternalLink.tsx";
import { OWNER_ENTRIES } from "./owner-entries.ts";
import type { OwnerEntry } from "./owner-entries.ts";
import { pathOf, sectionOf } from "./routing.ts";
import type { Shell } from "./shell-context.ts";
import { signedInLine } from "./text.ts";
import { revealSectionAfterRender } from "./use-hash-target.ts";

function Entry({
  entry,
  path,
  follow,
}: Readonly<{ entry: OwnerEntry; path: string; follow: () => void }>) {
  const section = sectionOf(entry.path);
  const here = pathOf(entry.path) === path;

  const go = useCallback(() => {
    follow();

    if (here && section !== "") revealSectionAfterRender(section);
  }, [follow, here, section]);

  return (
    <li>
      <InternalLink
        className="om-row"
        to={entry.path}
        aria-current={here && section === "" ? "page" : undefined}
        data-focus-key={entry.path}
        onFollow={go}
      >
        {entry.label}
      </InternalLink>
    </li>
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
      <button type="button" className="om-row" data-focus-key="sign-out" onClick={press}>
        {SETTINGS.signOut}
      </button>
      <Alert text={failed ? SETTINGS.signOutFailed : null} />
    </>
  );
}

export function OwnerMenuBody({ shell, follow }: Readonly<{ shell: Shell; follow: () => void }>) {
  return (
    <>
      <p className="om-who">{signedInLine(window.location.host)}</p>
      <ul role="list" className="om-list">
        {OWNER_ENTRIES.map((entry) => (
          <Entry key={entry.path} entry={entry} path={shell.path} follow={follow} />
        ))}
      </ul>
      <hr className="om-rule" />
      <SignOut signedOut={shell.signedOut} />
    </>
  );
}
