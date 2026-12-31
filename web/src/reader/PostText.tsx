import { memo, useId, useMemo } from "react";
import type { ComponentProps } from "react";

import { markPlugins } from "./highlight-marks.ts";
import type { MarkSpan } from "./highlight-marks.ts";
import { MarkdownTree } from "./MarkdownTree.tsx";
import { usePostTextComponents } from "./PostTextComponents.tsx";
import { TEXT_CLASS } from "./reader-class.ts";
import { FOOTNOTES_LABEL, footnoteBackLabel } from "./reader-text.ts";
import { FootnoteScope } from "./ReaderLink.tsx";
import { NO_IMAGES, PictureScope, usePictures } from "./StoredPicture.tsx";
import type { SizedImages } from "./StoredPicture.tsx";
import { MARKDOWN_CLASS } from "./text-class.ts";

const FOOTNOTES: ComponentProps<typeof MarkdownTree>["footnotes"] = {
  footnoteLabel: FOOTNOTES_LABEL,
  footnoteBackLabel,
  footnoteLabelProperties: { className: ["sr-only"] },
};

const ROOT_CLASS = `grid grid-cols-[minmax(0,1fr)] gap-5 ${TEXT_CLASS}`;

export const PostText = memo(function PostText({
  text,
  targetKey,
  spans,
  itemId = null,
  images = NO_IMAGES,
  headPicture = null,
  pasted = false,
}: Readonly<{
  text: string;
  targetKey: string;
  spans: ReadonlyArray<MarkSpan>;
  itemId?: number | null;
  images?: SizedImages;
  headPicture?: string | null;
  pasted?: boolean;
}>) {
  const scope = useId();

  const { components, quotes } = usePostTextComponents(targetKey, pasted);
  const pictures = usePictures(itemId, images);

  const options = useMemo(() => ({ ...FOOTNOTES, clobberPrefix: `${scope}-` }), [scope]);
  const rehype = useMemo(
    () => markPlugins(spans, itemId, quotes, headPicture),
    [spans, itemId, quotes, headPicture],
  );

  return (
    <div className={ROOT_CLASS} data-target={targetKey}>
      <FootnoteScope value={scope}>
        <PictureScope value={pictures}>
          <MarkdownTree
            text={text}
            parts={components}
            classes={MARKDOWN_CLASS}
            footnotes={options}
            rehypePlugins={rehype}
          />
        </PictureScope>
      </FootnoteScope>
    </div>
  );
});
