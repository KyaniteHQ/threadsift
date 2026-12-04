import { type Place, PlaceLink } from "./PlaceLink.tsx";

export function EmptyState({
  heading = null,
  line,
  link = null,
}: Readonly<{ heading?: string | null; line: string; link?: Place | null }>) {
  return (
    <div className="empty">
      {heading === null ? null : <h2 tabIndex={-1}>{heading}</h2>}
      <p>{line}</p>
      {link === null ? null : <PlaceLink to={link} />}
    </div>
  );
}
