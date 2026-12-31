export function pixelsOf(value: string): number | null {
  const pixels = Number(value.replace(/px$/u, ""));

  return value === "" || Number.isNaN(pixels) ? null : pixels;
}

export function remsOf(value: string): number | null {
  return value.endsWith("rem") ? pixelsOf(value.slice(0, -"rem".length)) : null;
}
