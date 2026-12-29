export interface Sender {
  readonly origin: string | undefined;
  readonly fetchSite: string | undefined;
  readonly urlHost: string;
}

export function sentByOwnPage(
  { origin, fetchSite, urlHost }: Readonly<Sender>,
  publicOrigin: string | null,
): boolean {
  return (
    fetchSite === "same-origin" &&
    origin !== undefined &&
    (publicOrigin === null || origin === publicOrigin) &&
    URL.canParse(origin) &&
    new URL(origin).host === urlHost
  );
}
