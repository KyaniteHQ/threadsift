import { brotliDecompressSync } from "node:zlib";

const HEADER_BYTES = 48;
const KNOWN_TAGS =
  "cmap head hhea hmtx maxp name OS/2 post cvt fpgm glyf loca prep CFF VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill".split(
    " ",
  );
const OWN_TAG = 63;
const REWRITTEN = new Set(["glyf", "loca"]);
const UNTOUCHED = 3;
const TYPO_METRICS = 0b1000_0000;
const CAP_HEIGHT_SINCE = 2;

interface Table {
  readonly tag: string;
  readonly length: number;
}

export interface FontMetrics {
  readonly ascent: number;
  readonly descent: number;
  readonly capHeight: number;
}

function tablesOf(font: Readonly<Buffer>): { tables: ReadonlyArray<Table>; end: number } {
  let at = HEADER_BYTES;

  const variableNumber = (high = 0): number => {
    const byte = font.readUInt8(at++);
    const value = high * 128 + (byte & 127);

    return byte > 127 ? variableNumber(value) : value;
  };

  const tables = Array.from({ length: font.readUInt16BE(12) }, () => {
    const flags = font.readUInt8(at++);
    const known = flags & OWN_TAG;
    const tag =
      known === OWN_TAG ? font.toString("latin1", at, (at += 4)).trim() : (KNOWN_TAGS[known] ?? "");
    const version = flags >> 6;
    const length = variableNumber();
    const isRewritten = REWRITTEN.has(tag) ? version !== UNTOUCHED : version !== 0;

    return { tag, length: isRewritten ? variableNumber() : length };
  });

  return { tables, end: at };
}

export function fontMetricsOf(font: Readonly<Buffer>): FontMetrics | null {
  const { tables, end } = tablesOf(font);
  const data = brotliDecompressSync(font.subarray(end, end + font.readUInt32BE(20)));
  const starts = new Map<string, number>();
  let start = 0;

  for (const { tag, length } of tables) {
    starts.set(tag, start);
    start += length;
  }

  const head = starts.get("head");
  const hhea = starts.get("hhea");
  const os2 = starts.get("OS/2");

  if (head === undefined || hhea === undefined || os2 === undefined) return null;

  if (data.readUInt16BE(os2) < CAP_HEIGHT_SINCE) return null;

  const em = data.readUInt16BE(head + 18);
  const vertical = (data.readUInt16BE(os2 + 62) & TYPO_METRICS) === 0 ? hhea + 4 : os2 + 68;

  return {
    ascent: data.readInt16BE(vertical) / em,
    descent: -data.readInt16BE(vertical + 2) / em,
    capHeight: data.readInt16BE(os2 + 88) / em,
  };
}
