import type { ReactNode } from "react";

import { STORED_PICTURE_TEXT } from "../../../src/core/contract/reader-url.ts";
import { PictureSign } from "./PictureSign.tsx";

export function QuoteText({ text }: Readonly<{ text: string }>): ReactNode {
  const nodes: Array<ReactNode> = [];
  let offset = 0;

  for (const words of text.split(STORED_PICTURE_TEXT)) {
    if (offset > 0) nodes.push(<PictureSign key={offset} />);

    nodes.push(words);
    offset += words.length + 1;
  }

  return nodes;
}
