import type { ResetWay } from "../../src/core/contract/access-contract.ts";
import { OWNER_KEY, RESET } from "./access-text.ts";
import { AuthShell } from "./AuthShell.tsx";
import { OwnerKeyReveal } from "./OwnerKeyReveal.tsx";
import { ResetForm } from "./ResetForm.tsx";
import { useReset } from "./use-reset.ts";

export function ResetScreen({ way, signedIn }: Readonly<{ way: ResetWay; signedIn: () => void }>) {
  const reset = useReset(way, signedIn);

  return (
    <AuthShell>
      {reset.ownerKey === null ? (
        <ResetForm way={way} reset={reset} />
      ) : (
        <OwnerKeyReveal
          value={reset.ownerKey}
          title={OWNER_KEY.changed}
          heading="h1"
          className="auth-title"
          label={RESET.done}
          done={reset.done}
        />
      )}
    </AuthShell>
  );
}
