import { useId, useRef } from "react";

import type { CreatedToken } from "../../../src/core/contract/access-wire.ts";
import { SETTINGS } from "../base/access-text.ts";
import { filled } from "../base/filled.ts";
import { scopeList } from "../base/scope-text.ts";
import { SETTINGS_PAGE } from "../base/settings-text.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { useHiddenResult } from "../base/use-hidden-result.ts";
import { PLAIN_BUTTON_CLASS } from "./button-class.ts";
import { Copyable } from "./Copyable.tsx";
import { FORM_CLASS } from "./form-class.ts";
import { RevealTitle } from "./RevealTitle.tsx";

export type RevealedToken = Readonly<Pick<CreatedToken, "name" | "scopes"> & { value: string }>;

export function TokenReveal({
  name,
  value,
  scopes,
  done,
}: RevealedToken & Readonly<{ done: () => void }>) {
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);

  useFocusOnMount(title);
  useHiddenResult(SETTINGS_PAGE.tokenReady);

  return (
    <section className={FORM_CLASS} aria-labelledby={titleId}>
      <RevealTitle place="setting" id={titleId} ref={title}>
        {filled(SETTINGS.revealTitleNamed, { name })}
      </RevealTitle>
      <p className="text-body">
        {filled(SETTINGS.revealScopes, { scopes: scopeList(scopes) })} {SETTINGS.revealPaste}
      </p>
      <Copyable label={SETTINGS.tokenValue} value={value} />
      <button type="button" className={`${PLAIN_BUTTON_CLASS} justify-self-start`} onClick={done}>
        {SETTINGS.done}
      </button>
    </section>
  );
}
