import { type Place, PlaceLink } from "./PlaceLink.tsx";

export function EmptyState({
  heading,
  line,
  link = null,
}: Readonly<{ heading: string; line: string; link?: Place | null }>) {
  return (
    <div className="empty">
      <h2 tabIndex={-1}>{heading}</h2>
      <p>{line}</p>
      {link === null ? null : <PlaceLink to={link} />}
    </div>
  );
}
