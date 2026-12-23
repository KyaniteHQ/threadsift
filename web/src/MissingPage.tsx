import { LIBRARY_PATH } from "./address.ts";
import { InternalLink } from "./InternalLink.tsx";
import { PageFrame } from "./PageFrame.tsx";
import { NO_PAGE } from "./text.ts";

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
