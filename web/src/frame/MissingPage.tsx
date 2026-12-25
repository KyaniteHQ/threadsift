import { LIBRARY_PATH } from "../base/address.ts";
import { NO_PAGE } from "../base/text.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { PageFrame } from "./PageFrame.tsx";

export function MissingPage() {
  return (
    <PageFrame title={NO_PAGE.missing} column="notice">
      <main className="pg-col">
        <div className="acts">
          <InternalLink className="btn btn-acc" to={LIBRARY_PATH}>
            {NO_PAGE.toLibrary}
          </InternalLink>
        </div>
      </main>
    </PageFrame>
  );
}
