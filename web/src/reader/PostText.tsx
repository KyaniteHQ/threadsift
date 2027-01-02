import { memo, useCallback, useId, useMemo, useRef } from "react";
import type { ComponentProps } from "react";

import type { HastNode } from "../../../src/core/contract/text-projection.ts";
import { languageOf } from "../base/language.ts";
import { markedTree, textPlugins } from "./highlight-marks.ts";
import type { MarkSpan } from "./highlight-marks.ts";
import { withLeadPicture } from "./lead-picture.ts";
import { MarkdownTree } from "./MarkdownTree.tsx";
import type { ReportHeadings } from "./post-headings.ts";
import { LanguageScope, usePostTextComponents } from "./PostTextComponents.tsx";
import { FOOTNOTES_LABEL, footnoteBackLabel } from "./reader-text.ts";
import { FootnoteScope } from "./ReaderLink.tsx";
import { NO_IMAGES, PictureScope, usePictures } from "./StoredPicture.tsx";
import type { SizedImages } from "./StoredPicture.tsx";
import { usePostTextRoot } from "./use-post-text-root.ts";

const FOOTNOTES: ComponentProps<typeof MarkdownTree>["footnotes"] = {
  footnoteLabel: FOOTNOTES_LABEL,
  footnoteBackLabel,
  footnoteLabelProperties: { className: ["vh"] },
};

export const PostText = memo(function PostText({
  text,
  targetKey,
  language,
  spans,
  itemId = null,
  images = NO_IMAGES,
  headPicture = null,
  pasted = false,
  onHeadings = null,
}: Readonly<{
  text: string;
  targetKey: string;
  language: string | null;
  spans: ReadonlyArray<MarkSpan>;
  itemId?: number | null;
  images?: SizedImages;
  headPicture?: string | null;
  pasted?: boolean;
  onHeadings?: ReportHeadings | null;
}>) {
  const root = useRef<HTMLDivElement>(null);
  const scope = useId();

  const { components, quotes } = usePostTextComponents(targetKey, pasted);
  const pictures = usePictures(itemId, images);

  const options = useMemo(() => ({ ...FOOTNOTES, clobberPrefix: `${scope}-` }), [scope]);
  const plugins = useMemo(() => textPlugins(quotes), [quotes]);
  const marked = useCallback(
    (tree: HastNode) => {
      const shown = markedTree(tree, spans, itemId);

      return headPicture === null ? shown : withLeadPicture(shown, headPicture);
    },
    [spans, itemId, headPicture],
  );

  usePostTextRoot(root, onHeadings);

  return (
    <div ref={root} className="md" lang={languageOf(language)} data-target={targetKey}>
      <FootnoteScope value={scope}>
        <PictureScope value={pictures}>
          <LanguageScope value={languageOf(language)}>
            <MarkdownTree
              text={text}
              parts={components}
              footnotes={options}
              rehypePlugins={plugins}
              marked={marked}
            />
          </LanguageScope>
        </PictureScope>
      </FootnoteScope>
    </div>
  );
});
