import type { MediaInfo } from './mediaInfo';
import { processImage } from './imageProcess';
import { splitExt, withinTolerance } from './naming';

export interface OutputResult {
  blob: Blob;
  outW: number;
  outH: number;
  adjusted: boolean;
  /** La medida del archivo final coincide exactamente con la marcada. */
  exact: boolean;
  note: string;
}

async function readDims(blob: Blob): Promise<{ w: number; h: number } | null> {
  try {
    const bmp = await createImageBitmap(blob);
    const d = { w: bmp.width, h: bmp.height };
    bmp.close();
    return d;
  } catch {
    return null;
  }
}

/**
 * Deja la pieza en la medida marcada (si es imagen y la diferencia está dentro de la tolerancia)
 * y verifica el archivo resultante leyéndolo de nuevo.
 */
export async function prepareOutput(file: Blob, name: string, info: MediaInfo, marked: { width: number; height: number } | undefined, tol: number, adjust: boolean): Promise<OutputResult> {
  const realW = info.width;
  const realH = info.height;
  if (!marked) return { blob: file, outW: realW, outH: realH, adjusted: false, exact: false, note: 'Sin marcación en el nombre.' };
  const same = marked.width === realW && marked.height === realH;
  if (same) return { blob: file, outW: realW, outH: realH, adjusted: false, exact: true, note: 'Ya tenía la medida marcada.' };
  if (info.kind !== 'image') return { blob: file, outW: realW, outH: realH, adjusted: false, exact: false, note: 'Video: la medida no se ajusta aquí (usa Convertir video).' };
  if (!withinTolerance(realW, realH, marked.width, marked.height, tol)) return { blob: file, outW: realW, outH: realH, adjusted: false, exact: false, note: `Fuera de la tolerancia de ±${tol} px: no se ajusta, hay que pedir el arte de nuevo.` };
  if (!adjust) return { blob: file, outW: realW, outH: realH, adjusted: false, exact: false, note: 'Dentro de tolerancia; se entrega sin ajustar.' };

  const ext = splitExt(name).ext;
  const res = await processImage(file, {
    sizeMode: 'exact',
    width: marked.width,
    height: marked.height,
    percent: 100,
    fit: 'cover',
    background: '#000000',
    noUpscale: false,
    format: ext === 'png' ? 'png' : ext === 'webp' ? 'webp' : 'jpeg',
    quality: 95,
  });
  const check = (await readDims(res.blob)) ?? { w: res.outW, h: res.outH };
  const exact = check.w === marked.width && check.h === marked.height;
  return {
    blob: res.blob,
    outW: check.w,
    outH: check.h,
    adjusted: true,
    exact,
    note: exact ? `Ajustada de ${realW}×${realH} a ${check.w}×${check.h} (recorte centrado de ${Math.abs(realW - marked.width)}/${Math.abs(realH - marked.height)} px).` : `Se intentó ajustar pero quedó en ${check.w}×${check.h}.`,
  };
}

export interface ValidationEntry {
  original: string;
  final: string;
  status: string;
  marked?: { width: number; height: number; tag?: string };
  realW: number;
  realH: number;
  fps?: number;
  out?: OutputResult;
  problems: string[];
}

export function validationText(title: string, entries: ValidationEntry[], tol: number): string {
  const now = new Date();
  const lines = [
    `VALIDACIÓN DE ENTREGA — ${title}`,
    `Generado: ${now.toLocaleString('es-CO')} · Tolerancia ±${tol} px`,
    `Piezas: ${entries.length} · Ajustadas: ${entries.filter((e) => e.out?.adjusted).length} · Exactas a la marcación: ${entries.filter((e) => e.out?.exact).length}`,
    ''.padEnd(72, '='),
  ];
  entries.forEach((e, i) => {
    lines.push(`${i + 1}. ${e.final}`);
    if (e.original !== e.final) lines.push(`   Nombre original: ${e.original}`);
    lines.push(`   Estado: ${e.status}`);
    lines.push(`   Marcado: ${e.marked ? `${e.marked.tag ? `(${e.marked.tag}) ` : ''}${e.marked.width}×${e.marked.height}` : '—'}`);
    lines.push(`   Medida recibida: ${e.realW}×${e.realH}${e.fps ? ` · ${e.fps} fps` : ''}`);
    if (e.out) lines.push(`   Medida entregada: ${e.out.outW}×${e.out.outH} ${e.out.exact ? '✔ coincide' : '✘ no coincide'} — ${e.out.note}`);
    e.problems.forEach((p) => lines.push(`   • ${p}`));
    lines.push('');
  });
  return lines.join('\n');
}
