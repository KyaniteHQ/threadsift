import { AuthShell } from "./AuthShell.tsx";
import { PageFrame } from "./PageFrame.tsx";
import { NO_PAGE, RETRY_LABEL } from "./text.ts";

function TryAgain({ retry }: Readonly<{ retry: () => void }>) {
  return (
    <button type="button" className="btn btn-acc" onClick={retry}>
      {RETRY_LABEL}
    </button>
  );
}

export function Unreachable({ retry }: Readonly<{ retry: () => void }>) {
  return (
    <AuthShell>
      <div className="stack">
        <div role="alert">
          <h1 className="door-title door-lead">{NO_PAGE.unreachable}</h1>
        </div>
        <div className="acts">
          <TryAgain retry={retry} />
        </div>
      </div>
    </AuthShell>
  );
}

export function PageNotLoaded({ retry }: Readonly<{ retry: () => void }>) {
  return (
    <PageFrame title={NO_PAGE.notLoaded} column="notice">
      <main className="pg-col">
        <div className="acts">
          <TryAgain retry={retry} />
        </div>
      </main>
    </PageFrame>
  );
}
