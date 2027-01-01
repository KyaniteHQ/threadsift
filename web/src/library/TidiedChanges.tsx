import { useId } from "react";

import { itemPath } from "../../../src/core/contract/item-path.ts";
import { UNTITLED } from "../../../src/core/contract/reader-text.ts";
import type { Tidying } from "../../../src/core/contract/tidying-contract.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { changesOf } from "./tidied-text.ts";

function Steps({ title, lines }: Readonly<{ title: string; lines: ReadonlyArray<string> }>) {
  const id = useId();

  return (
    <div>
      <p id={id} className="tidied-title">
        {title}
      </p>
      <ul aria-labelledby={id}>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

export function TidiedChanges({ tidying }: Readonly<{ tidying: Tidying }>) {
  if (tidying.caller === null) {
    return changesOf(tidying).map((steps) => <Steps key={steps.title} {...steps} />);
  }

  return (
    <ul>
      {tidying.corrected.map(({ id, title }) => (
        <li key={id}>
          <InternalLink className="tidied-item" to={itemPath(id)}>
            {title ?? UNTITLED}
          </InternalLink>
        </li>
      ))}
    </ul>
  );
}
