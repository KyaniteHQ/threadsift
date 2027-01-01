import { useCallback } from "react";

import { LIBRARY_PATH } from "../base/address.ts";
import { useNavigate } from "../base/navigate-context.ts";
import { useInternalLink } from "../base/routing.ts";
import { WORDMARK_LINK_LABEL } from "../base/text.ts";

export function Wordmark() {
  return <>Threadsift</>;
}

export function MastheadBrand({
  home,
  startOver,
}: Readonly<{ home: boolean; startOver: (() => void) | undefined }>) {
  const navigate = useNavigate();

  const follow = useInternalLink(
    useCallback(() => {
      if (startOver === undefined) navigate(LIBRARY_PATH);
      else startOver();
    }, [navigate, startOver]),
  );

  return home ? (
    <h1 className="wordmark">
      <a href={LIBRARY_PATH} onClick={follow}>
        <Wordmark />
      </a>
    </h1>
  ) : (
    <a className="wordmark" href={LIBRARY_PATH} aria-label={WORDMARK_LINK_LABEL} onClick={follow}>
      <Wordmark />
    </a>
  );
}
