export interface Sender {
  readonly origin: string | undefined;
  readonly fetchSite: string | undefined;
  readonly urlHost: string;
}

export function originsAt(urlHost: string): ReadonlyArray<string> {
  return ["https", "http"].map((scheme) => new URL(`${scheme}://${urlHost}`).origin);
}

export function sentByOwnPage({ origin, fetchSite, urlHost }: Readonly<Sender>): boolean {
  return fetchSite === "same-origin" && origin !== undefined && originsAt(urlHost).includes(origin);
}
