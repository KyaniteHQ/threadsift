import { useId } from "react";

import type { Scope } from "../../src/core/contract/agent-token-contract.ts";
import { SETTINGS } from "./access-text.ts";
import { CopyableSecret } from "./CopyableSecret.tsx";
import { filled } from "./filled.ts";
import { scopeList } from "./ScopePicker.tsx";
import { useInSetting } from "./setting-context.ts";
import { SETTING_H3, SETTING_REVEAL } from "./SettingParts.tsx";
import { SETTINGS_PAGE } from "./settings-text.ts";
import { QUIET_BUTTON } from "./SwapButton.tsx";
import { useHiddenResult } from "./use-hidden-result.ts";

export function TokenReveal({
  name,
  value,
  scopes,
  done,
}: Readonly<{ name: string; value: string; scopes: ReadonlyArray<Scope>; done: () => void }>) {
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
