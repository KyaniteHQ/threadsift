import { createContext, use, useMemo } from "react";
import type { ReactNode } from "react";

import { isImageRouteOf, keyOfFileRoute } from "../../../src/core/contract/file-keys.ts";
import type { ImageSize } from "../../../src/core/contract/image-size.ts";
import type { SizedImage } from "../../../src/core/contract/item-image.ts";
import { useFailedPicture } from "../kit/use-failed-picture.ts";
import { Mark } from "./Mark.tsx";
import type { PartProps } from "./MarkdownTree.tsx";
import { Link } from "./ReaderLink.tsx";
import { LINK_CLASS } from "./text-class.ts";

const TALLEST = "70dvh";

interface StoredImage {
  readonly size: ImageSize;
  readonly sourceUrl: string;
}

interface Pictures {
  readonly itemId: number;
  readonly images: ReadonlyMap<string, StoredImage>;
}

export const PictureScope = createContext<Pictures | null>(null);

export type SizedImages = ReadonlyArray<SizedImage>;

export const NO_IMAGES: SizedImages = [];

export function usePictures(itemId: number | null, images: SizedImages): Pictures | null {
  return useMemo(
    () =>
      itemId === null
        ? null
        : {
            itemId,
            images: new Map(
              images.map(({ url, width, height, sourceUrl }) => [
                url,
                { size: { width, height }, sourceUrl },
              ]),
            ),
          },
    [itemId, images],
  );
}

type PictureAttributes = Pick<PartProps, "src" | "alt" | "title" | "data-highlights">;

function pictureLabel(href: string, alt: string | undefined): string {
  return alt === undefined || alt === "" ? href : alt;
}

function reservedWidth({ width, height }: Readonly<ImageSize>): string {
  return `min(${width}px, calc(${TALLEST} * ${width} / ${height}))`;
}

function marked(highlights: string | undefined, picture: ReactNode): ReactNode {
  return highlights === undefined ? picture : <Mark data-highlights={highlights}>{picture}</Mark>;
}

function PictureLink({
  href,
  alt,
  target = href,
}: Readonly<{ href: string; alt: string | undefined; target?: string }>) {
  const projectedAsPlaceholder = (alt ?? "") === "" && keyOfFileRoute(href) !== null;

  return (
    <Link
      className={LINK_CLASS}
      href={target}
      failedPicture={projectedAsPlaceholder ? href : undefined}
    >
      {pictureLabel(href, alt)}
    </Link>
  );
}

function StoredPicture({
  href,
  alt,
  title,
  image,
  "data-highlights": highlights,
}: Readonly<PictureAttributes & { href: string; image: StoredImage | undefined }>) {
  const { failed, fail } = useFailedPicture();

  const style = image === undefined ? undefined : { width: reservedWidth(image.size) };

  if (failed) {
    const original = image?.sourceUrl ?? "";

    return marked(
      highlights,
      <PictureLink href={href} alt={alt} target={original === "" ? href : original} />,
    );
  }

  return (
    <span className="block w-fit max-w-full bg-tint not-first:mt-3">
      {marked(
        highlights,
        <img
          className="h-auto max-h-[70dvh] max-w-full object-contain object-top"
          src={href}
          alt={alt ?? ""}
          title={title}
          width={image?.size.width}
          height={image?.size.height}
          style={style}
          loading="lazy"
          decoding="async"
          onError={fail}
        />,
      )}
    </span>
  );
}

export function Picture({
  src,
  alt,
  title,
  "data-highlights": highlights,
}: Readonly<PictureAttributes>) {
  const pictures = use(PictureScope);
  const href = src ?? "";

  return pictures !== null && isImageRouteOf(href, pictures.itemId) ? (
    <StoredPicture
      key={href}
      href={href}
      alt={alt}
      title={title}
      image={pictures.images.get(href)}
      data-highlights={highlights}
    />
  ) : (
    <PictureLink href={href} alt={alt} />
  );
}
