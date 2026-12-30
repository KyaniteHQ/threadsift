export interface Sender {
  readonly origin: string | undefined;
  readonly fetchSite: string | undefined;
  readonly urlHost: string;
}

export function sentByOwnPage({ origin, fetchSite, urlHost }: Readonly<Sender>): boolean {
  return (
    fetchSite === "same-origin" &&
    origin !== undefined &&
    URL.canParse(origin) &&
    new URL(origin).host === urlHost
  );
}
