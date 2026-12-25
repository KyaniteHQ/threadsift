import { memo, useId, useMemo, useRef } from "react";
import type { ComponentProps } from "react";
import Markdown from "react-markdown";

import { GFM_PLUGINS } from "../../../src/core/contract/gfm-markdown.ts";
import { readerUrl } from "../../../src/core/contract/reader-url.ts";
import { FOOTNOTES_LABEL, footnoteBackLabel } from "../data/reader-text.ts";
import { markPlugins } from "./highlight-marks.ts";
import type { MarkSpan } from "./highlight-marks.ts";
import type { PostHeading } from "./post-headings.ts";
import { usePostTextComponents } from "./PostTextComponents.tsx";
import { FootnoteScope } from "./ReaderLink.tsx";
import { NO_IMAGES, PictureScope, usePictures } from "./StoredPicture.tsx";
import type { SizedImages } from "./StoredPicture.tsx";
import { usePostTextRoot } from "./use-post-text-root.ts";

const FOOTNOTES: NonNullable<ComponentProps<typeof Markdown>["remarkRehypeOptions"]> = {
  footnoteLabel: FOOTNOTES_LABEL,
  footnoteBackLabel,
  footnoteLabelProperties: { className: ["vh"] },
};

export const PostText = memo(function PostText({
  text,
  targetKey,
  spans,
  itemId = null,
  images = NO_IMAGES,
  headPicture = null,
  onHeadings = null,
}: Readonly<{
  text: string;
  targetKey: string;
  spans: ReadonlyArray<MarkSpan>;
  itemId?: number | null;
  images?: SizedImages;
  headPicture?: string | null;
  onHeadings?: ((headings: ReadonlyArray<PostHeading>) => void) | null;
}>) {
  const root = useRef<HTMLDivElement>(null);
  const scope = useId();

  const { components, quotes } = usePostTextComponents(targetKey);
  const pictures = usePictures(itemId, images);

  const options = useMemo(() => ({ ...FOOTNOTES, clobberPrefix: `${scope}-` }), [scope]);
  const rehype = useMemo(
    () => markPlugins(spans, itemId, quotes, headPicture),
    [spans, itemId, quotes, headPicture],
  );

  usePostTextRoot(root, onHeadings);

  return (
    <div ref={root} className="md" data-target={targetKey}>
      <FootnoteScope value={scope}>
        <PictureScope value={pictures}>
          <Markdown
            remarkPlugins={GFM_PLUGINS}
            rehypePlugins={rehype}
            remarkRehypeOptions={options}
            components={components}
            urlTransform={readerUrl}
          >
            {text}
          </Markdown>
        </PictureScope>
      </FootnoteScope>
    </div>
  );
});
