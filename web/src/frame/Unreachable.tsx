import { NO_PAGE, RETRY_LABEL } from "../base/text.ts";
import { AuthShell, DoorTitle } from "../kit/AuthShell.tsx";
import { MAIN_BUTTON_CLASS } from "../kit/button-class.ts";
import { FORM_CLASS } from "../kit/form-class.ts";
import { SettledAnnouncement } from "../kit/SettledAnnouncement.tsx";
import { ContentColumn } from "./ContentColumn.tsx";
import { ContentPage } from "./ContentPage.tsx";

function TryAgain({ retry }: Readonly<{ retry: () => void }>) {
  return (
    <button type="button" className={MAIN_BUTTON_CLASS} onClick={retry}>
      {RETRY_LABEL}
    </button>
  );
}

export function Unreachable({ retry }: Readonly<{ retry: () => void }>) {
  return (
    <AuthShell>
      <div className={FORM_CLASS}>
        <DoorTitle>{NO_PAGE.unreachable}</DoorTitle>
        <SettledAnnouncement text={NO_PAGE.unreachable} />
        <TryAgain retry={retry} />
      </div>
    </AuthShell>
  );
}

export function PageNotLoaded({ retry }: Readonly<{ retry: () => void }>) {
  return (
    <ContentPage title={NO_PAGE.notLoaded} busy={false}>
      <ContentColumn>
        <TryAgain retry={retry} />
      </ContentColumn>
    </ContentPage>
  );
}
