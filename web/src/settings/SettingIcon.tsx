import type { SettingId } from "../base/address.ts";
import { SourceLogo } from "../frame/SourceLogo.tsx";

const LOGO_SOURCES = { "x-posts": "x", reddit: "reddit", github: "github" } as const;

const STROKES = {
  look: "M4 19L10 5l6 14M6 15h8M17 19v-7",
  ai: "M7 7h10v10H7zM10 7V3M14 7V3M10 21v-4M14 21v-4M7 10H3M7 14H3M21 10h-4M21 14h-4",
  "grok-bot": "M5 8h14v11H5zM12 8V4M9 13v2M15 13v2",
  "threadsift-bot": "M5 8h14v11H5zM12 8V4M9 13v2M15 13v2",
  backup: "M4 8h16v12H4zM3 4h18v4H3zM10 12h4",
  "owner-key": "M12 15a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM11 12l8-8M16 7l3 3",
  tokens: "M5 7l5 5-5 5M13 17h6",
} as const satisfies Record<Exclude<SettingId, keyof typeof LOGO_SOURCES>, string>;

const hasLogo = (id: SettingId): id is keyof typeof LOGO_SOURCES => id in LOGO_SOURCES;

export function SettingIcon({ id }: Readonly<{ id: SettingId }>) {
  if (hasLogo(id)) return <SourceLogo source={LOGO_SOURCES[id]} />;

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
