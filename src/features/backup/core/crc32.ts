const POLYNOMIAL = 0xed_b8_83_20;

const LANES = 8;

function bytewiseTable(): Uint32Array {
  return Uint32Array.from({ length: 256 }, (_, start) => {
    let value = start;

    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) === 1 ? POLYNOMIAL ^ (value >>> 1) : value >>> 1;
    }

    return value;
  });
}

function lanedTable(): Uint32Array {
  const table = new Uint32Array(LANES * 256);
  const first = bytewiseTable();

  table.set(first);

  for (let at = 256; at < table.length; at += 1) {
    const before = table[at - 256] ?? 0;

    table[at] = (first[before & 0xff] ?? 0) ^ (before >>> 8);
  }

  return table;
}

const TABLE = lanedTable();

const lane = (number: number, byte: number): number => TABLE[number * 256 + (byte & 0xff)] ?? 0;

export function crc32(bytes: Uint8Array, previous = 0): number {
  const words = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const laned = bytes.length - (bytes.length % LANES);
  let crc = ~previous;

  for (let at = 0; at < laned; at += LANES) {
    const low = crc ^ words.getInt32(at, true);
    const high = words.getInt32(at + 4, true);

    crc =
      lane(7, low) ^
      lane(6, low >>> 8) ^
      lane(5, low >>> 16) ^
      lane(4, low >>> 24) ^
      lane(3, high) ^
      lane(2, high >>> 8) ^
      lane(1, high >>> 16) ^
      lane(0, high >>> 24);
  }

  for (let at = laned; at < bytes.length; at += 1) {
    crc = lane(0, crc ^ (bytes[at] ?? 0)) ^ (crc >>> 8);
  }

  return ~crc >>> 0;
}
