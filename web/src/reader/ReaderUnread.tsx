import { LIBRARY_PATH } from "../base/address.ts";
import { useRoute } from "../base/navigate-context.ts";
import { pageNameAt } from "../base/pages.ts";
import { READER_FAILED } from "../data/reader-text.ts";
import { AlertRegion } from "../frame/RetryRegions.tsx";
import { DemoNotice } from "../kit/DemoNotice.tsx";
import { BackControl } from "./BackControl.tsx";
import { ReaderLoading } from "./ReaderColumn.tsx";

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
        <div className="rd-state">
          <AlertRegion
            className="rd-notice"
            buttonClass="btn"
            text={failed ? READER_FAILED : null}
            retry={retry}
          />
          {failed ? null : <ReaderLoading />}
        </div>
      </div>
    </section>
  );
}
