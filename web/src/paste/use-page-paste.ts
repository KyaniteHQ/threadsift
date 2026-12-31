import { useCallback } from "react";

import { itemPath } from "../../../src/core/contract/item-path.ts";
import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { LIBRARY_PATH } from "../base/address.ts";
import { useNavigate } from "../base/navigate-context.ts";
import { saveLink } from "../store/api.ts";
import { usePaste } from "./use-paste.ts";
import type { PasteQueue } from "./use-paste.ts";

const NO_QUEUE: PasteQueue = { next: null, taken: NOTHING };

export function usePagePaste() {
  const navigate = useNavigate();

  const open = useCallback(
    (id: number) => {
      navigate(itemPath(id));
    },
    [navigate],
  );

  const added = useCallback(() => {
    navigate(LIBRARY_PATH);
  }, [navigate]);

  return usePaste({
    save: saveLink,
    focusOnMount: false,
    queue: NO_QUEUE,
    open,
    added,
    landed: NOTHING,
  });
}
