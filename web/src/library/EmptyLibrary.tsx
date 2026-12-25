import { IMPORT_PATH } from "../base/address.ts";
import { DEMO_TEXT, EMPTY_LIST } from "../base/text.ts";
import { useVisitor } from "../data/database-context.ts";
import { IMPORT } from "../data/import-text.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { PlaceLink } from "../kit/PlaceLink.tsx";
import { LibraryPasteBox } from "./LibraryPaste.tsx";

export function EmptyLibrary({ providerSaved }: Readonly<{ providerSaved: boolean }>) {
  const visitor = useVisitor();

  return (
    <div className="zero">
      <h2 tabIndex={-1}>{EMPTY_LIST.heading}</h2>
      <p>{visitor ? DEMO_TEXT.library : EMPTY_LIST.line}</p>
      {visitor ? null : (
        <>
          <LibraryPasteBox place="empty" />
          <p className="zero-links">
            <InternalLink className="btn btn-quiet" to={IMPORT_PATH}>
              {IMPORT.start}
            </InternalLink>
          </p>
          {providerSaved ? null : (
            <p className="zero-ai">
              {EMPTY_LIST.noProvider} <PlaceLink to="ai-settings" />
            </p>
          )}
        </>
      )}
    </div>
  );
}
