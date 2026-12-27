import type { ComponentProps, RefObject } from "react";

import { NO_PAGE, RETRY_LABEL } from "../base/text.ts";
import { AuthShell } from "../kit/AuthShell.tsx";
import { Page, PageBody, PageHead } from "./PageFrame.tsx";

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

function NotLoaded({
  pane,
  retry,
}: Readonly<{ pane?: RefObject<HTMLElement | null>; retry: () => void }>) {
  return (
    <>
      <PageHead title={NO_PAGE.notLoaded} />
      <main ref={pane} className="pg-col" tabIndex={-1}>
        <div className="acts">
          <TryAgain retry={retry} />
        </div>
      </main>
    </>
  );
}

export function PageNotLoaded({ retry }: Readonly<{ retry: () => void }>) {
  return (
    <Page column="notice">
      <NotLoaded retry={retry} />
    </Page>
  );
}

export function LibraryNotLoaded({
  pane,
  covered,
  retry,
}: Required<ComponentProps<typeof NotLoaded>> & Readonly<{ covered: boolean }>) {
  return (
    <PageBody column="notice" inert={covered}>
      <NotLoaded pane={pane} retry={retry} />
    </PageBody>
  );
}
