import { useMemo, useState } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import { NO_HEADINGS } from "./post-headings.ts";
import type { PostHeading, ReportHeadings } from "./post-headings.ts";
import { NO_CONTENTS, contentsOf } from "./reader-sections.ts";
import type { ContentsView } from "./reader-sections.ts";
import type { DetailState } from "./use-item-detail.ts";

export type ContentsList = ContentsView & { readonly report: ReportHeadings | null };

export function useContents(
  item: Readonly<Item>,
  state: Readonly<DetailState>,
  hasRoom: boolean,
): ContentsList {
  const [headings, report] = useState<ReadonlyArray<PostHeading>>(NO_HEADINGS);

  return useMemo(() => {
    const view =
      hasRoom && state.status === "ready" ? contentsOf(item, state.detail, headings) : NO_CONTENTS;

    return { ...view, report: hasRoom ? report : null };
  }, [item, state, headings, hasRoom]);
}
