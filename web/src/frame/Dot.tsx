export function Dot({ className = "" }: Readonly<{ className?: string }>) {
  return <span aria-hidden="true" className={`size-(--dot) shrink-0 bg-dot ${className}`} />;
}
