import { AlertRegion } from "../frame/RetryRegions.tsx";
import { DemoNotice } from "../kit/DemoNotice.tsx";
import { BackControl } from "./BackControl.tsx";
import { READER_FAILED } from "./reader-text.ts";
import { ReaderLoading } from "./ReaderColumn.tsx";

export function ReaderUnread({
  failed,
  retry,
  close,
}: Readonly<{ failed: boolean; retry: () => void; close: () => void }>) {
  return (
    <section className="reader" aria-busy={!failed}>
      <DemoNotice />
      <div className="rd-bar">
        <BackControl close={close} />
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
