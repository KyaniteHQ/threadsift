import { useDemoMode } from "./database-context.ts";
import { type Place, PlaceLink } from "./PlaceLink.tsx";

export function EmptyState({
  heading,
  line,
  demoLine,
  link = null,
}: Readonly<{ heading: string; line: string; demoLine?: string; link?: Place | null }>) {
  const demo = useDemoMode();
  return (
    <div className="empty">
      <h2 tabIndex={-1}>{heading}</h2>
      <p>{demo ? (demoLine ?? line) : line}</p>
      {link === null ? null : <PlaceLink to={link} />}
    </div>
  );
}
