/**
 * Quitar el audio de un MP4/MOV sin recodificar ni pasar por FFmpeg: se borran las pistas de sonido
 * del índice (moov) y, si el índice va antes de los datos, se corrigen las posiciones de la pista de video.
 * Es instantáneo (solo se lee el índice). Los bytes del audio quedan en el archivo pero ya ninguna pista
 * los usa, así que los players lo ven sin audio.
 * Devuelve null si el archivo no es un MP4/MOV que se pueda tocar así (fragmentado, raro…): entonces se usa FFmpeg.
 */

interface Box {
  type: string;
  start: number;
  size: number;
  header: number;
}

const typeAt = (b: Uint8Array, o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

function readBoxes(b: Uint8Array, from: number, to: number): Box[] | null {
  const out: Box[] = [];
  let o = from;
  while (o + 8 <= to) {
    const dv = new DataView(b.buffer, b.byteOffset + o);
    let size = dv.getUint32(0);
    let header = 8;
    if (size === 1) {
      if (o + 16 > to) return null;
      size = Number(dv.getBigUint64(8));
      header = 16;
    } else if (size === 0) size = to - o;
    if (size < header || o + size > to) return null;
    out.push({ type: typeAt(b, o + 4), start: o, size, header });
    o += size;
  }
  return o === to ? out : null;
}

async function topLevel(file: Blob): Promise<Box[] | null> {
  const out: Box[] = [];
  let o = 0;
  while (o + 8 <= file.size) {
    const h = new Uint8Array(await file.slice(o, Math.min(o + 16, file.size)).arrayBuffer());
    const dv = new DataView(h.buffer);
    let size = dv.getUint32(0);
    let header = 8;
    if (size === 1) {
      if (h.length < 16) return null;
      size = Number(dv.getBigUint64(8));
      header = 16;
    } else if (size === 0) size = file.size - o;
    if (size < header || o + size > file.size) return null;
    out.push({ type: typeAt(h, 4), start: o, size, header });
    o += size;
  }
  return o === file.size ? out : null;
}

function handlerOf(b: Uint8Array, trak: Box): string | undefined {
  const kids = readBoxes(b, trak.start + trak.header, trak.start + trak.size);
  const mdia = kids?.find((k) => k.type === 'mdia');
  if (!mdia) return undefined;
  const hdlr = readBoxes(b, mdia.start + mdia.header, mdia.start + mdia.size)?.find((k) => k.type === 'hdlr');
  // hdlr: versión/flags (4) + pre_defined (4) + handler_type (4)
  return hdlr ? typeAt(b, hdlr.start + hdlr.header + 8) : undefined;
}

/** Resta `delta` a las posiciones de los fragmentos (stco/co64) dentro de una pista. Devuelve false si no se pudo. */
function shiftOffsets(b: Uint8Array, box: Box, delta: number): boolean {
  const kids = readBoxes(b, box.start + box.header, box.start + box.size);
  if (!kids) return false;
  for (const k of kids) {
    if (k.type === 'mdia' || k.type === 'minf' || k.type === 'stbl') {
      if (!shiftOffsets(b, k, delta)) return false;
    } else if (k.type === 'stco' || k.type === 'co64') {
      const dv = new DataView(b.buffer, b.byteOffset + k.start + k.header);
      const n = dv.getUint32(4);
      for (let i = 0; i < n; i++) {
        if (k.type === 'stco') {
          const v = dv.getUint32(8 + i * 4) - delta;
          if (v < 0) return false;
          dv.setUint32(8 + i * 4, v);
        } else {
          const v = dv.getBigUint64(8 + i * 8) - BigInt(delta);
          if (v < 0n) return false;
          dv.setBigUint64(8 + i * 8, v);
        }
      }
    }
  }
  return true;
}

export async function stripAudioMp4(file: Blob): Promise<{ blob: Blob; removed: number } | null> {
  try {
    const top = await topLevel(file);
    if (!top || top.some((x) => x.type === 'moof')) return null;
    const moov = top.find((x) => x.type === 'moov');
    const firstMdat = top.find((x) => x.type === 'mdat');
    if (!moov || !firstMdat || moov.size > 200e6) return null;
    const b = new Uint8Array(await file.slice(moov.start, moov.start + moov.size).arrayBuffer());
    const local = { ...moov, start: 0 };
    const kids = readBoxes(b, local.header, local.size);
    if (!kids) return null;
    const traks = kids.filter((k) => k.type === 'trak');
    const audio = traks.filter((t) => handlerOf(b, t) === 'soun');
    if (!audio.length) return { blob: file, removed: 0 };
    if (!traks.some((t) => handlerOf(b, t) === 'vide')) return null;
    const keep = kids.filter((k) => !audio.includes(k));
    const removedBytes = audio.reduce((s, t) => s + t.size, 0);
    const newSize = moov.size - removedBytes;
    const out = new Uint8Array(newSize);
    // Cabecera de moov con su nuevo tamaño.
    out.set(b.subarray(0, local.header), 0);
    const hv = new DataView(out.buffer);
    if (local.header === 16) hv.setBigUint64(8, BigInt(newSize));
    else hv.setUint32(0, newSize);
    let o = local.header;
    const placed: Box[] = [];
    for (const k of keep) {
      out.set(b.subarray(k.start, k.start + k.size), o);
      placed.push({ ...k, start: o });
      o += k.size;
    }
    // Si el índice va antes de los datos, todo lo que sigue se corre hacia atrás.
    if (moov.start < firstMdat.start) {
      for (const k of placed) if (k.type === 'trak' && !shiftOffsets(out, k, removedBytes)) return null;
    }
    const blob = new Blob([file.slice(0, moov.start), out, file.slice(moov.start + moov.size)], { type: file.type || 'video/mp4' });
    return { blob, removed: audio.length };
  } catch {
    return null;
  }
}
