import { useCallback, useState } from "react";
import type { SyntheticEvent } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { ShelfItem } from "../../../src/core/contract/shelf-contract.ts";
import { SourceSign } from "./SourceSign.tsx";

const SMALL_PICTURE_LONG_SIDE = 600;

type Picture = Readonly<
  Pick<HTMLImageElement, "complete" | "naturalWidth" | "naturalHeight">
> | null;

function RowPicture({
  image,
  eager,
  broke,
}: Readonly<{
  image: NonNullable<Item["image"]>;
  eager: boolean;
  broke: (url: string) => void;
}>) {
  const [fit, setFit] = useState<"whole" | "crop" | null>(null);

  const measure = useCallback((node: Picture) => {
    if (node !== null && node.complete && node.naturalWidth > 0) {
      const longSide = Math.max(node.naturalWidth, node.naturalHeight);
      setFit(longSide <= SMALL_PICTURE_LONG_SIDE ? "whole" : "crop");
    }
  }, []);

  const loaded = useCallback(
    ({ currentTarget }: SyntheticEvent<HTMLImageElement>) => {
      measure(currentTarget);
    },
    [measure],
  );

  const fail = useCallback(() => {
    broke(image.url);
  }, [broke, image.url]);

  return (
    <span className="it-pic">
      <img
        ref={measure}
        data-fit={fit ?? "pending"}
        onLoad={loaded}
        src={image.url}
        alt={image.alt}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        onError={fail}
      />
    </span>
  );
}

export function Cover({ source, cover }: Readonly<Pick<ShelfItem, "source" | "cover">>) {
  return (
    <span className="it-pic it-cover" aria-hidden="true">
      {cover === null ? (
        <SourceSign source={source} />
      ) : (
        <span className="it-cover-text" dir="auto">
          {`“${cover}”`}
        </span>
      )}
    </span>
  );
}

export function ItemArt({
  source,
  image,
  cover,
  eager,
}: Readonly<Pick<ShelfItem, "source" | "image" | "cover"> & { eager: boolean }>) {
  const [broken, setBroken] = useState<string | null>(null);

  return image === null || image.url === broken ? (
    <Cover source={source} cover={cover} />
  ) : (
    <RowPicture key={image.url} image={image} eager={eager} broke={setBroken} />
  );
}
