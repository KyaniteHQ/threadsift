import { RESET } from "../base/access-text.ts";
import { LIBRARY_PATH } from "../base/address.ts";
import { FORM_LINK_CLASS } from "./button-class.ts";
import { InternalLink } from "./InternalLink.tsx";

export function ResetBack() {
  return (
    <InternalLink className={FORM_LINK_CLASS} to={LIBRARY_PATH}>
      {RESET.back}
    </InternalLink>
  );
}
