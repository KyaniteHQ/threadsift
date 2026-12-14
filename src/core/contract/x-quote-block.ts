const STATUS_LINK = /^https:\/\/x\.com\/[^/]+\/status\/[0-9]+$/u;

export const QUOTES_NOT_SAVED_NOTE = "Quoted posts were not saved.";

export function quoteHeaderLink(author: string, id: string): string {
  return `https://x.com/${author}/status/${id}`;
}

export function isQuoteHeaderLink(url: string): boolean {
  return STATUS_LINK.test(url);
}
