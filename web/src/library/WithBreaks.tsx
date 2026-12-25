import { Fragment } from "react";

import { keyed } from "../base/keyed.ts";

export function WithBreaks({ text, at }: Readonly<{ text: string; at: Readonly<RegExp> }>) {
  return keyed(text.split(at)).map(({ key, text: part }) => (
    <Fragment key={key}>
      <wbr aria-hidden="true" />
      {part}
    </Fragment>
  ));
}
