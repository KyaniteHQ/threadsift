const PATHS = {
  bulb: [
    "M9 18h6",
    "M10 21h4",
    "M12 3a6 6 0 0 0-3.8 10.7c0.6 0.5 0.8 1.1 0.8 1.8h6c0-0.7 0.2-1.3 0.8-1.8A6 6 0 0 0 12 3z",
  ],
  speech: ["M4 5h16v11h-9l-4 4v-4H4z", "M12 8v3", "M12 13.2v0.01"],
  stop: ["M8.7 4h6.6L20 8.7v6.6L15.3 20H8.7L4 15.3V8.7z", "M12 8v4.5", "M12 16v0.01"],
  info: ["M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0z", "M12 11v5", "M12 8v0.01"],
  spin: ["M12 4a8 8 0 1 0 8 8"],
  check: ["M5 12.5l4.5 4.5L19 7.5"],
  refresh: [
    "M20 11a8 8 0 0 0-14.3-4.9L4 8",
    "M4 4v4h4",
    "M4 13a8 8 0 0 0 14.3 4.9L20 16",
    "M20 20v-4h-4",
  ],
  warn: ["M12 4l9 16H3z", "M12 10v4", "M12 17.5v0.01"],
  external: ["M14 5h5v5", "M19 5l-8 8", "M18 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4"],
  menu: ["M4 7h16", "M4 12h16", "M4 17h16"],
  close: ["M6 6l12 12", "M18 6L6 18"],
  plus: ["M12 6v12", "M6 12h12"],
  minus: ["M6 12h12"],
  back: ["M11 5l-7 7 7 7", "M4 12h16"],
  up: ["M5 11l7-7 7 7", "M12 4v16"],
  down: ["M5 13l7 7 7-7", "M12 20V4"],
  search: ["M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0z", "M20 20l-3.5-3.5"],
  chevron: ["M6 9l6 6 6-6"],
  key: ["M12 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0", "M10.8 10.8L20 20", "M16 16l2.5-2.5"],
  person: ["M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0", "M4 21a8 8 0 0 1 16 0"],
  picture: ["M4 5h16v14H4z", "M4 16l4.5-4.5 3.5 3.5 2.5-2.5L20 17", "M15.5 9.5v0.01"],
  article: ["M6 4h12v16H6z", "M9 8h6", "M9 12h6", "M9 16h3"],
  link: [
    "M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1",
    "M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  ],
} as const;

export function Icon({
  name,
  className,
  label,
}: Readonly<{ name: keyof typeof PATHS; className: string; label?: string | undefined }>) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      aria-hidden={label === undefined ? "true" : undefined}
      role={label === undefined ? undefined : "img"}
      aria-label={label}
    >
      {PATHS[name].map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  );
}
