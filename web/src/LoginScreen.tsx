import { LOGIN, OWNER_KEY } from "./access-text.ts";
import { RESET_PATH } from "./address.ts";
import { AuthShell } from "./AuthShell.tsx";
import { InternalLink } from "./InternalLink.tsx";
import { OwnerKeyField, UsernameHint } from "./OwnerKeyField.tsx";
import { SwapButton } from "./SwapButton.tsx";
import { useFocusOnMount } from "./use-form.ts";
import { useLogin } from "./use-login.ts";

export function LoginScreen({
  signedIn,
  notice,
  needsOwnerKey,
}: Readonly<{
  signedIn: () => void;
  notice: string | undefined;
  needsOwnerKey: boolean;
}>) {
  const { key, visibility, resetRequired, busy, onSubmit } = useLogin(signedIn);
  const needsKey = needsOwnerKey || resetRequired;
  useFocusOnMount(key.ref, !needsKey);

  return (
    <AuthShell>
      <div className="stack">
        <h1 className="door-title door-lead">{LOGIN.heading}</h1>
        {notice === undefined ? null : <output>{notice}</output>}
        {needsKey ? (
          <>
            <p aria-live="polite" aria-atomic="true">
              {LOGIN.needsKey}
            </p>
            <div className="acts">
              <InternalLink className="btn btn-acc" to={RESET_PATH}>
                {LOGIN.lost}
              </InternalLink>
            </div>
          </>
        ) : (
          <form className="stack" method="post" onSubmit={onSubmit}>
            <UsernameHint />
            <OwnerKeyField
              field={key}
              label={OWNER_KEY.title}
              shown={visibility.shown}
              toggle={visibility.toggle}
            />
            <div className="acts">
              <SwapButton label={LOGIN.signIn} busyLabel={LOGIN.signingIn} busy={busy} />
              <InternalLink className="btn btn-quiet" to={RESET_PATH}>
                {LOGIN.lost}
              </InternalLink>
            </div>
          </form>
        )}
      </div>
    </AuthShell>
  );
}
