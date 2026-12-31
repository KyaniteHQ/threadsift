const BASE_CLASS = {
  row: "relative flex gap-4 md:gap-8",
  title: "mb-1 max-w-title font-display leading-row tracking-row text-balance wrap-anywhere",
  picture: "aspect-square shrink-0 self-start bg-ghost object-cover md:aspect-8/5",
} as const;

export const ROW_CLASS = {
  strong: `${BASE_CLASS.row} py-4 md:py-5`,
  quiet: `${BASE_CLASS.row} py-3`,
} as const;

export const TITLE_CLASS = {
  strong: `${BASE_CLASS.title} text-row font-title`,
  quiet: `${BASE_CLASS.title} text-row-read font-seen`,
} as const;

export const NAME_CLASS = {
  strong:
    "bg-(image:--stroke) box-decoration-clone bg-size-[100%_0.3em] bg-bottom bg-no-repeat decoration-(--mark-line) decoration-2 underline-offset-4 group-hover:bg-size-[100%_1.36em] group-hover:text-(--mark-text) group-hover:underline",
  quiet: "decoration-1 underline-offset-4 group-hover:underline",
} as const;

export const PICTURE_CLASS = {
  strong: `${BASE_CLASS.picture} w-pic-s md:w-pic`,
  quiet: `${BASE_CLASS.picture} w-16 md:w-pic-seen`,
} as const;

export type Weight = keyof typeof ROW_CLASS;
