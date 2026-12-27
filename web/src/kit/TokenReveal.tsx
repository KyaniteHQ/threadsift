import { useId } from "react";

import type { CreatedToken } from "../../../src/core/contract/access-wire.ts";
import { SETTINGS } from "../base/access-text.ts";
import { filled } from "../base/filled.ts";
import { scopeList } from "../base/scope-text.ts";
import { useInSetting } from "../base/setting-context.ts";
import { SETTINGS_PAGE } from "../base/settings-text.ts";
import { useHiddenResult } from "../base/use-hidden-result.ts";
import { CopyableSecret } from "./CopyableSecret.tsx";
import { SETTING_H3, SETTING_REVEAL } from "./SettingParts.tsx";
import { QUIET_BUTTON } from "./SwapButton.tsx";

export type RevealedToken = Readonly<Pick<CreatedToken, "name" | "scopes"> & { value: string }>;

export function TokenReveal({
  name,
  value,
  scopes,
  done,
}: RevealedToken & Readonly<{ done: () => void }>) {
  const titleId = useId();
  const noteId = useId();
  const inSetting = useInSetting();

  useHiddenResult(SETTINGS_PAGE.tokenReady);

  return (
    <section className={inSetting ? SETTING_REVEAL : "reveal"} aria-labelledby={titleId}>
      <h3 id={titleId} className={inSetting ? SETTING_H3 : "reveal-title"}>
        {filled(SETTINGS.revealTitleNamed, { name })}
      </h3>
      <p>{filled(SETTINGS.revealScopes, { scopes: scopeList(scopes) })}</p>
      <p id={noteId}>{SETTINGS.revealPaste}</p>
      <CopyableSecret
        value={value}
        label={SETTINGS.tokenValue}
        helpId={noteId}
        copyError={SETTINGS.copyFailed}
        focus
      />
      <button type="button" className={inSetting ? QUIET_BUTTON : "btn btn-block"} onClick={done}>
        {SETTINGS.done}
      </button>
    </section>
  );
}
