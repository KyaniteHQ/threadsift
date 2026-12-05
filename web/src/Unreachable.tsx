import { LOGIN } from "./access-text.ts";
import { AssertiveNote } from "./Alert.tsx";
import { AuthShell } from "./AuthShell.tsx";
import { RETRY_LABEL } from "./text.ts";

export function Unreachable({ retry }: Readonly<{ retry: () => void }>) {
  return (
    <AuthShell>
      <div className="stack">
        <AssertiveNote>{LOGIN.unreachable}</AssertiveNote>
        <button type="button" className="btn btn-acc" onClick={retry}>
          {RETRY_LABEL}
        </button>
      </div>
    </AuthShell>
  );
}
