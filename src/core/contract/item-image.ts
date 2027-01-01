import { z } from "zod";

import { fileRouteOf } from "./file-keys.ts";

export const ItemImageSchema = z
  .object({ url: z.string(), alt: z.string() })
  .describe(
    "The picture of the Item. `url` is a path on this Instance, and an agent token reads it with the `read` scope.",
  );

type ItemImage = z.infer<typeof ItemImageSchema>;

export interface ImageColumns {
  readonly imageKey: string | null;
  readonly imageAlt: string | null;
}

export function itemImageOf({ imageKey, imageAlt }: Readonly<ImageColumns>): ItemImage | null {
  return imageKey === null ? null : { url: fileRouteOf(imageKey), alt: imageAlt ?? "" };
}

export const SizedImageSchema = z.object({
  url: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  sourceUrl: z.string(),
});

export type SizedImage = z.infer<typeof SizedImageSchema>;
