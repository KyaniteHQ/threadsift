import { APP_LANGUAGE } from "../base/language.ts";
import { PictureSign } from "../kit/PictureSign.tsx";
import { highlightsWithin } from "./highlight-ids.ts";
import { Mark } from "./Mark.tsx";
import type { PartProps } from "./MarkdownTree.tsx";
import { DRAWING_LABEL } from "./reader-text.ts";

export function CellBreak({ children }: Readonly<Pick<PartProps, "children">>) {
  return (
    <>
      {children}
      <br data-projection-ignore="" data-copied="" />
    </>
  );
}

export function Drawing({ node, children }: Readonly<PartProps>) {
  const highlights = highlightsWithin(node);
  const isNamed = node.children?.some(({ properties }) => properties?.hidden !== true) ?? false;
  const sign = isNamed ? <PictureSign /> : <PictureSign word={DRAWING_LABEL} />;

  return (
    <>
      <span dir="ltr" lang={APP_LANGUAGE} data-projection-ignore="" data-copied="">
        {highlights === null ? sign : <Mark data-highlights={highlights}>{sign}</Mark>}
        {isNamed ? " " : null}
      </span>
      {children}
    </>
  );
}

export function DrawingDescription({ children }: Readonly<Pick<PartProps, "children">>) {
  return (
    <>
      <span data-projection-ignore="" data-copied="">
        :{" "}
      </span>
      {children}
    </>
  );
}
