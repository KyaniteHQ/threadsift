import { useCallback, useState } from "react";
import type { SyntheticEvent } from "react";

import { coverTextOf } from "../../../src/core/contract/cover-text.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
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

function Cover({ item }: Readonly<{ item: Item }>) {
  const words = coverTextOf(item);

  return (
    <span className="it-pic it-cover" aria-hidden="true">
      {words === null ? (
        <SourceSign source={item.source} />
      ) : (
        <span className="it-cover-text" dir="auto">
          {`“${words}”`}
        </span>
      )}
    </span>
  );
}

export function ItemArt({ item, eager }: Readonly<{ item: Item; eager: boolean }>) {
  const { image } = item;
  const [broken, setBroken] = useState<string | null>(null);

  return image === null || image.url === broken ? (
    <Cover item={item} />
  ) : (
    <RowPicture key={image.url} image={image} eager={eager} broke={setBroken} />
  );
}
