/**
 * ZIP sin compresión (STORE) armado como un Blob de partes: los archivos no se copian en memoria,
 * solo se leen una vez por trozos para calcular el CRC-32 que exige el formato.
 * Mucho más rápido que JSZip con videos (JSZip procesa todo en trozos de 16 KB).
 * Nombres en UTF-8 (tildes y ñ). Usa ZIP64 cuando pasa de 4 GB o de 65535 archivos.
 */

const TABLE = (() => {
  const t = new Uint32Array(256 * 8);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  // Tablas extra para procesar 8 bytes por vuelta (slicing-by-8).
  for (let i = 0; i < 256; i++) for (let s = 1; s < 8; s++) t[s * 256 + i] = (t[(s - 1) * 256 + i] >>> 8) ^ t[t[(s - 1) * 256 + i] & 0xff];
  return t;
})();

function crcUpdate(crc: number, b: Uint8Array): number {
  let c = ~crc >>> 0;
  let i = 0;
  const n = b.length;
  const T = TABLE;
  for (; i + 8 <= n; i += 8) {
    const lo = (c ^ (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24))) >>> 0;
    c =
      T[7 * 256 + (lo & 0xff)] ^
      T[6 * 256 + ((lo >>> 8) & 0xff)] ^
      T[5 * 256 + ((lo >>> 16) & 0xff)] ^
      T[4 * 256 + (lo >>> 24)] ^
      T[3 * 256 + b[i + 4]] ^
      T[2 * 256 + b[i + 5]] ^
      T[256 + b[i + 6]] ^
      T[b[i + 7]];
  }
  for (; i < n; i++) c = T[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

const CHUNK = 8 * 1024 * 1024;

async function crcOf(blob: Blob, onBytes: (n: number) => void): Promise<number> {
  let crc = 0;
  for (let o = 0; o < blob.size; o += CHUNK) {
    const part = new Uint8Array(await blob.slice(o, Math.min(o + CHUNK, blob.size)).arrayBuffer());
    crc = crcUpdate(crc, part);
    onBytes(part.length);
  }
  return crc;
}

function dosTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export async function fastZip(files: { name: string; blob: Blob }[], onProgress: (pct: number) => void): Promise<Blob> {
  const enc = new TextEncoder();
  const { time, date } = dosTime(new Date());
  const total = files.reduce((s, f) => s + f.blob.size, 0) || 1;
  let done = 0;
  const parts: BlobPart[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const size = f.blob.size;
    const crc = await crcOf(f.blob, (n) => {
      done += n;
      onProgress((done / total) * 100);
    });
    const big = size >= 0xffffffff || offset >= 0xffffffff;
    // Cabecera local (con extra ZIP64 si hace falta).
    const lExtra = big ? 20 : 0;
    const lh = new DataView(new ArrayBuffer(30 + name.length + lExtra));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint16(4, big ? 45 : 20, true);
    lh.setUint16(6, 0x0800, true); // nombres en UTF-8
    lh.setUint16(8, 0, true); // STORE
    lh.setUint16(10, time, true);
    lh.setUint16(12, date, true);
    lh.setUint32(14, crc, true);
    lh.setUint32(18, big ? 0xffffffff : size, true);
    lh.setUint32(22, big ? 0xffffffff : size, true);
    lh.setUint16(26, name.length, true);
    lh.setUint16(28, lExtra, true);
    new Uint8Array(lh.buffer).set(name, 30);
    if (big) {
      lh.setUint16(30 + name.length, 0x0001, true);
      lh.setUint16(32 + name.length, 16, true);
      lh.setBigUint64(34 + name.length, BigInt(size), true);
      lh.setBigUint64(42 + name.length, BigInt(size), true);
    }
    parts.push(lh.buffer, f.blob);
    // Entrada del directorio central.
    const cExtra = big ? 28 : 0;
    const ch = new DataView(new ArrayBuffer(46 + name.length + cExtra));
    ch.setUint32(0, 0x02014b50, true);
    ch.setUint16(4, (3 << 8) | 45, true);
    ch.setUint16(6, big ? 45 : 20, true);
    ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, 0, true);
    ch.setUint16(12, time, true);
    ch.setUint16(14, date, true);
    ch.setUint32(16, crc, true);
    ch.setUint32(20, big ? 0xffffffff : size, true);
    ch.setUint32(24, big ? 0xffffffff : size, true);
    ch.setUint16(28, name.length, true);
    ch.setUint16(30, cExtra, true);
    ch.setUint32(38, (0o100644 << 16) >>> 0, true);
    ch.setUint32(42, big ? 0xffffffff : offset, true);
    new Uint8Array(ch.buffer).set(name, 46);
    if (big) {
      ch.setUint16(46 + name.length, 0x0001, true);
      ch.setUint16(48 + name.length, 24, true);
      ch.setBigUint64(50 + name.length, BigInt(size), true);
      ch.setBigUint64(58 + name.length, BigInt(size), true);
      ch.setBigUint64(66 + name.length, BigInt(offset), true);
    }
    central.push(new Uint8Array(ch.buffer));
    offset += lh.byteLength + size;
  }
  const cdStart = offset;
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  parts.push(...central.map((c) => c.buffer as ArrayBuffer));
  const zip64 = cdStart >= 0xffffffff || files.length >= 0xffff;
  if (zip64) {
    const z = new DataView(new ArrayBuffer(56 + 20));
    z.setUint32(0, 0x06064b50, true);
    z.setBigUint64(4, 44n, true);
    z.setUint16(12, 45, true);
    z.setUint16(14, 45, true);
    z.setBigUint64(24, BigInt(files.length), true);
    z.setBigUint64(32, BigInt(files.length), true);
    z.setBigUint64(40, BigInt(cdSize), true);
    z.setBigUint64(48, BigInt(cdStart), true);
    z.setUint32(56, 0x07064b50, true);
    z.setBigUint64(64, BigInt(cdStart + cdSize), true);
    z.setUint32(72, 1, true);
    parts.push(z.buffer);
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, zip64 ? 0xffff : files.length, true);
  end.setUint16(10, zip64 ? 0xffff : files.length, true);
  end.setUint32(12, zip64 ? 0xffffffff : cdSize, true);
  end.setUint32(16, zip64 ? 0xffffffff : cdStart, true);
  parts.push(end.buffer);
  onProgress(100);
  return new Blob(parts, { type: 'application/zip' });
}
