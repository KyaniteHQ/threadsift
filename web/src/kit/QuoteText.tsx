import type { ReactNode } from "react";

import { STORED_PICTURE_TEXT } from "../../../src/core/contract/reader-url.ts";
import { PICTURE_LABEL } from "../data/item-text.ts";
import { Icon } from "./Icon.tsx";
import { MARKED_CLASS } from "./text-class.ts";

export function MarkedQuote({ text }: Readonly<{ text: string }>) {
  const nodes: Array<ReactNode> = [];
  let offset = 0;

  for (const words of text.split(STORED_PICTURE_TEXT)) {
    if (offset > 0) {
      nodes.push(
        <Icon key={offset} name="picture" className="inline size-5" label={PICTURE_LABEL} />,
      );
    }

    nodes.push(words);
    offset += words.length + 1;
  }

  return <span className={`px-0.5 ${MARKED_CLASS}`}>{nodes}</span>;
}
