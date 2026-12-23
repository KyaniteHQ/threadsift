import { LIBRARY_PATH } from "./address.ts";
import { BackControl } from "./BackControl.tsx";
import { DemoNotice } from "./DemoNotice.tsx";
import { useRoute } from "./navigate-context.ts";
import { pageNameAt } from "./pages.ts";
import { READER_FAILED } from "./reader-text.ts";
import { ReaderLoading } from "./ReaderColumn.tsx";
import { AlertRegion } from "./RetryRegions.tsx";

export function ReaderUnread({
  failed,
  retry,
  close,
}: Readonly<{ failed: boolean; retry: () => void; close: () => void }>) {
  const { back } = useRoute();

  return (
    <section className="reader" aria-busy={!failed}>
      <DemoNotice />
      <div className="rd-bar">
        <BackControl page={pageNameAt(back ?? LIBRARY_PATH)} close={close} />
      </div>
      <div className="rd-col">
        <AlertRegion
          className="rd-orig"
          buttonClass="btn btn-block"
          text={failed ? READER_FAILED : null}
          retry={retry}
        />
        {failed ? null : <ReaderLoading />}
      </div>
    </section>
  );
}
