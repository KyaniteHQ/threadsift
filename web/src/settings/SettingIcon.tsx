import type { SettingId } from "../base/address.ts";
import { SourceLogo } from "../frame/SourceLogo.tsx";

const LOGO_SOURCES = { "x-posts": "x", reddit: "reddit", github: "github" } as const;

const OBSIDIAN =
  "M19.355 18.538a68.967 68.959 0 0 0 1.858-2.954.81.81 0 0 0-.062-.9c-.516-.685-1.504-2.075-2.042-3.362-.553-1.321-.636-3.375-.64-4.377a1.707 1.707 0 0 0-.358-1.05l-3.198-4.064a3.744 3.744 0 0 1-.076.543c-.106.503-.307 1.004-.536 1.5-.134.29-.29.6-.446.914l-.31.626c-.516 1.068-.997 2.227-1.132 3.59-.124 1.26.046 2.73.815 4.481.128.011.257.025.386.044a6.363 6.363 0 0 1 3.326 1.505c.916.79 1.744 1.922 2.415 3.5zM8.199 22.569c.073.012.146.02.22.02.78.024 2.095.092 3.16.29.87.16 2.593.64 4.01 1.055 1.083.316 2.198-.548 2.355-1.664.114-.814.33-1.735.725-2.58l-.01.005c-.67-1.87-1.522-3.078-2.416-3.849a5.295 5.295 0 0 0-2.778-1.257c-1.54-.216-2.952.19-3.84.45.532 2.218.368 4.829-1.425 7.531zM5.533 9.938c-.023.1-.056.197-.098.29L2.82 16.059a1.602 1.602 0 0 0 .313 1.772l4.116 4.24c2.103-3.101 1.796-6.02.836-8.3-.728-1.73-1.832-3.081-2.55-3.831zM9.32 14.01c.615-.183 1.606-.465 2.745-.534-.683-1.725-.848-3.233-.716-4.577.154-1.552.7-2.847 1.235-3.95.113-.235.223-.454.328-.664.149-.297.288-.577.419-.86.217-.47.379-.885.46-1.27.08-.38.08-.72-.014-1.043-.095-.325-.297-.675-.68-1.06a1.6 1.6 0 0 0-1.475.36l-4.95 4.452a1.602 1.602 0 0 0-.513.952l-.427 2.83c.672.59 2.328 2.316 3.335 4.711.09.21.175.43.253.653z";

const STROKES = {
  look: "M4 19L10 5l6 14M6 15h8M17 19v-7",
  ai: "M7 7h10v10H7zM10 7V3M14 7V3M10 21v-4M14 21v-4M7 10H3M7 14H3M21 10h-4M21 14h-4",
  "grok-bot": "M5 8h14v11H5zM12 8V4M9 13v2M15 13v2",
  "threadsift-bot": "M5 8h14v11H5zM12 8V4M9 13v2M15 13v2",
  backup: "M4 8h16v12H4zM3 4h18v4H3zM10 12h4",
  "owner-key": "M12 15a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM11 12l8-8M16 7l3 3",
  tokens: "M5 7l5 5-5 5M13 17h6",
} as const satisfies Record<Exclude<SettingId, keyof typeof LOGO_SOURCES | "obsidian">, string>;

const hasLogo = (id: SettingId): id is keyof typeof LOGO_SOURCES => id in LOGO_SOURCES;

export function SettingIcon({ id }: Readonly<{ id: SettingId }>) {
  if (hasLogo(id)) return <SourceLogo source={LOGO_SOURCES[id]} />;

  if (id === "obsidian") {
    return (
      <svg className="size-(--ic-m) flex-none fill-current" viewBox="0 0 24 24" aria-hidden="true">
        <path d={OBSIDIAN} />
      </svg>
    );
  }

  return (
    <svg
      className="size-(--ic-m) flex-none fill-none stroke-current stroke-2"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d={STROKES[id]} />
    </svg>
  );
}
