import { PICTURE_LABEL } from "../data/item-text.ts";
import { Icon } from "./Icon.tsx";

export function PictureSign({ word }: Readonly<{ word?: string }>) {
  return (
    <span className="quote-pic">
      <Icon
        name="picture"
        className="ic ic-s"
        label={word === undefined ? PICTURE_LABEL : undefined}
      />
      {word}
    </span>
  );
}
