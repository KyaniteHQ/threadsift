import { LIBRARY_PATH } from "../base/address.ts";
import { WORDMARK_LINK_LABEL } from "../base/text.ts";
import { InternalLink } from "./InternalLink.tsx";

export function Wordmark() {
  return <>Threadsift</>;
}

export function MastheadBrand({ home }: Readonly<{ home: boolean }>) {
  return home ? (
    <h1 className="wordmark">
      <Wordmark />
    </h1>
  ) : (
    <InternalLink className="wordmark" to={LIBRARY_PATH} aria-label={WORDMARK_LINK_LABEL}>
      <Wordmark />
    </InternalLink>
  );
}
