import { ITEM_IMAGES_MAX, fits } from "./image-rules.ts";

export const PHOTO_NOT_SAVED = "A photo was not saved.";

export const X_AUTHOR_PICTURES_MAX = 20;

const IMAGE_HOST = "pbs.twimg.com";

const PROFILE_PATH = "/profile_images/";

const IMAGE_PATH_PREFIX = "/media/";

const IMAGE_SEPARATOR = "\n\n";

export const NO_TEXT = "(No text content)";

function underPath(address: string, prefix: string): boolean {
  const url = URL.parse(address);

  return (
    url !== null &&
    url.href === address &&
    fits(address) &&
    url.protocol === "https:" &&
    url.host === IMAGE_HOST &&
    url.username === "" &&
    url.password === "" &&
    url.pathname.startsWith(prefix) &&
    url.pathname.length > prefix.length
  );
}

export function isXImageUrl(address: string): boolean {
  return underPath(address, IMAGE_PATH_PREFIX);
}

export function isXProfileImage(address: string): boolean {
  return !address.includes("#") && underPath(address, PROFILE_PATH);
}

export function onlyXImages(addresses: ReadonlyArray<string>): Array<string> {
  return [...new Set(addresses.filter((address) => isXImageUrl(address)))].slice(
    0,
    ITEM_IMAGES_MAX,
  );
}

export function isImageLine(line: string): boolean {
  return line.startsWith("![](<") && line.endsWith(">)") && isXImageUrl(line.slice(5, -2));
}

export function withImages(text: string, images: ReadonlyArray<string>): string {
  return [
    ...(text.trim() === "" ? [] : [text]),
    ...images.map((address) => `![](<${address}>)`),
  ].join(IMAGE_SEPARATOR);
}

export function withoutPlaceholder<
  Post extends Readonly<{ text: string; images: ReadonlyArray<string> }>,
>(post: Post): Post {
  return post.images.length > 0 && post.text.trim() === NO_TEXT ? { ...post, text: "" } : post;
}
