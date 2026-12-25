import { useVisitor } from "../data/database-context.ts";
import { PlaceLink } from "./PlaceLink.tsx";
import type { Place } from "./PlaceLink.tsx";

export function EmptyState({
  heading = null,
  line,
  demoLine,
  link = null,
}: Readonly<{ heading?: string | null; line: string; demoLine?: string; link?: Place | null }>) {
  const visitor = useVisitor();
  return (
    <div className="empty">
      {heading === null ? null : <h2 tabIndex={-1}>{heading}</h2>}
      <p>{visitor ? (demoLine ?? line) : line}</p>
      {link === null ? null : <PlaceLink to={link} />}
    </div>
  );
}
