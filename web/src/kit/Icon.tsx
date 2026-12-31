const PATHS = {
  info: ["M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0z", "M12 11v5", "M12 8v0.01"],
  spin: ["M12 4a8 8 0 1 0 8 8"],
  check: ["M5 12.5l4.5 4.5L19 7.5"],
  external: ["M14 5h5v5", "M19 5l-8 8", "M18 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4"],
  close: ["M6 6l12 12", "M18 6L6 18"],
  back: ["M11 5l-7 7 7 7", "M4 12h16"],
  chevron: ["M6 9l6 6 6-6"],
  picture: ["M4 5h16v14H4z", "M4 16l4.5-4.5 3.5 3.5 2.5-2.5L20 17", "M15.5 9.5v0.01"],
  article: ["M6 4h12v16H6z", "M9 8h6", "M9 12h6", "M9 16h3"],
  file: ["M12 16V5", "M7 10l5-5 5 5", "M5 19h14"],
  key: ["M10 14a4 4 0 1 1-5.700 0 4 4 0 0 1 5.700 0z", "M10 14l9-9", "M15 9l3 3"],
  link: [
    "M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1",
    "M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  ],
} as const;

export function Icon({
  name,
  className = "size-5",
  label,
}: Readonly<{ name: keyof typeof PATHS; className?: string; label?: string }>) {
  return (
    <svg
      className={`shrink-0 fill-none stroke-current ${className}`}
      viewBox="0 0 24 24"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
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
