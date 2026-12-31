import { useId } from "react";

import { LOGIN, OWNER_KEY } from "../base/access-text.ts";
import { RESET_PATH } from "../base/address.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { supportsPasskeys } from "../data/passkey-browser.ts";
import { AuthShell } from "../kit/AuthShell.tsx";
import { InternalLink } from "../kit/InternalLink.tsx";
import { OwnerKeyField, UsernameHint } from "../kit/OwnerKeyField.tsx";
import { SettledAnnouncement } from "../kit/SettledAnnouncement.tsx";
import { SwapButton } from "../kit/SwapButton.tsx";
import { PasskeySignIn } from "./PasskeySignIn.tsx";
import { useLogin } from "./use-login.ts";

export function LoginScreen({
  signedIn,
  notice,
  passkey,
}: Readonly<{
  passkey: boolean;
  signedIn: () => void;
  notice: string | undefined;
}>) {
  const { key, visibility, busy, onSubmit } = useLogin(signedIn);
  const offered = passkey && supportsPasskeys();
  const heading = useId();
  useFocusOnMount(key.ref);

  return (
    <AuthShell>
      <div className="stack">
        <h1 id={heading} className="door-title door-lead">
          {LOGIN.heading}
        </h1>
        {notice === undefined ? null : <p>{notice}</p>}
        <SettledAnnouncement text={notice ?? ""} />
        {offered ? <PasskeySignIn signedIn={signedIn} /> : null}
        <form className="stack" method="post" onSubmit={onSubmit}>
          <UsernameHint />
          <OwnerKeyField
            field={key}
            label={OWNER_KEY.title}
            shown={visibility.shown}
            toggle={visibility.toggle}
            describedBy={heading}
            offersPasskeys={offered}
          />
          <div className="acts">
            <SwapButton
              label={LOGIN.signIn}
              busyLabel={LOGIN.signingIn}
              busy={busy}
              tone={offered ? "outlined" : "main"}
            />
            <InternalLink className="btn btn-quiet" to={RESET_PATH}>
              {LOGIN.lost}
            </InternalLink>
          </div>
        </form>
      </div>
    </AuthShell>
  );
}
