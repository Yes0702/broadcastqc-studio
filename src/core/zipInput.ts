import JSZip from 'jszip';
import { isImageName, isVideoName } from './mediaInfo';

export interface InputItem {
  file: File;
  /** Carpeta donde venía dentro del ZIP (o el nombre del ZIP). */
  folder?: string;
  /** Ruta de carpetas con que se cargó ("Campaña/HH"), para devolverlo con la misma estructura. */
  path?: string;
}

const JUNK = /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini|\._[^/]*)$|(^|\/)__MACOSX\//i;

/** Carpeta (relativa) de un archivo cargado desde una carpeta completa. */
const DIRS = new WeakMap<File, string>();
export function setRelDir(f: File, dir: string): void {
  if (dir) DIRS.set(f, dir);
}
export function relDir(f: File): string {
  const d = DIRS.get(f);
  if (d) return d;
  const w = (f as File & { webkitRelativePath?: string }).webkitRelativePath ?? '';
  return w.includes('/') ? w.slice(0, w.lastIndexOf('/')) : '';
}
const join = (...p: (string | undefined)[]) => p.filter(Boolean).join('/');
const lastSeg = (p: string) => p.split('/').filter(Boolean).pop();

/** Lee lo que se soltó en la zona de carga, entrando en las carpetas (y subcarpetas). */
export async function filesFromDrop(dt: DataTransfer): Promise<File[] | null> {
  type Entry = { isFile: boolean; isDirectory: boolean; name: string; fullPath: string; file?: (ok: (f: File) => void, err: (e: unknown) => void) => void; createReader?: () => { readEntries: (ok: (e: Entry[]) => void, err: (e: unknown) => void) => void } };
  const roots = Array.from(dt.items ?? [])
    .map((i) => (i as unknown as { webkitGetAsEntry?: () => Entry | null }).webkitGetAsEntry?.() ?? null)
    .filter((e): e is Entry => e !== null);
  if (!roots.some((e) => e.isDirectory)) return null;
  const out: File[] = [];
  const walk = async (e: Entry): Promise<void> => {
    if (e.isFile && e.file) {
      const f = await new Promise<File>((ok, err) => e.file!(ok, err));
      setRelDir(f, e.fullPath.replace(/^\//, '').split('/').slice(0, -1).join('/'));
      out.push(f);
    } else if (e.isDirectory && e.createReader) {
      const reader = e.createReader();
      for (;;) {
        const batch = await new Promise<Entry[]>((ok, err) => reader.readEntries(ok, err));
        if (!batch.length) break;
        for (const c of batch) await walk(c);
      }
    }
  };
  for (const r of roots) await walk(r);
  return out;
}

const ZIP_WARN_BYTES = 600 * 1024 * 1024;

function mimeOf(name: string): string {
  if (/\.mov$/i.test(name)) return 'video/quicktime';
  if (isVideoName(name)) return 'video/mp4';
  if (/\.png$/i.test(name)) return 'image/png';
  if (/\.webp$/i.test(name)) return 'image/webp';
  return 'image/jpeg';
}

/** Mensaje entendible para los errores de JSZip. */
function zipError(name: string, err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/compression\s*0*9\b|unknown/i.test(msg) && /compression/i.test(msg))
    return `"${name}" usa una compresión que el navegador no puede abrir (Deflate64: Windows la usa al comprimir archivos muy pesados). Descomprímelo y sube los archivos sueltos, o vuelve a comprimirlo con 7-Zip o WinRAR en formato ZIP normal.`;
  if (/encrypt/i.test(msg)) return `"${name}" tiene contraseña: descomprímelo y sube los archivos sueltos.`;
  if (/end of central directory|corrupted|invalid|signature/i.test(msg))
    return `"${name}" no se pudo abrir: parece incompleto o dañado (¿se terminó de descargar o de sincronizar?). Vuelve a descargarlo, o descomprímelo y sube los archivos sueltos.`;
  if (/allocation|memory|array buffer/i.test(msg)) return `"${name}" es demasiado grande para abrirlo en el navegador. Descomprímelo y sube los archivos sueltos.`;
  return `No se pudo abrir "${name}": ${msg}`;
}

async function expandOne(zipFile: Blob, zipName: string, base: string, kinds: { image: boolean; video: boolean }, depth: number, out: InputItem[], skipped: string[]): Promise<void> {
  const zip = await JSZip.loadAsync(zipFile);
  const entries = Object.values(zip.files).filter((e) => !e.dir && !JUNK.test(e.name));
  for (const e of entries) {
    const parts = e.name.split('/');
    const name = parts.pop() ?? e.name;
    // ZIP dentro del ZIP (pasa cuando comprimen una carpeta que ya traía un ZIP).
    if (/\.zip$/i.test(name) && depth < 2) {
      await expandOne(await e.async('blob'), name, join(base, ...parts), kinds, depth + 1, out, skipped);
      continue;
    }
    const ok = (kinds.image && isImageName(name)) || (kinds.video && isVideoName(name));
    if (!ok) {
      skipped.push(name);
      continue;
    }
    const blob = await e.async('blob');
    out.push({ file: new File([blob], name, { type: mimeOf(name) }), folder: parts[parts.length - 1] ?? zipName.replace(/\.zip$/i, ''), path: join(base, ...parts) });
  }
}

/**
 * Archivos cargados → piezas. Los ZIP se abren (también un ZIP dentro de otro) y se toman las imágenes
 * y/o videos según la pestaña. Devuelve los avisos para mostrar.
 */
export async function expandInputs(files: File[], kinds: { image: boolean; video: boolean }): Promise<{ items: InputItem[]; messages: { text: string; kind: 'warn' | 'error' }[] }> {
  const items: InputItem[] = [];
  const messages: { text: string; kind: 'warn' | 'error' }[] = [];
  const looseSkipped: string[] = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name) || /zip/.test(f.type)) {
      if (f.size > ZIP_WARN_BYTES) messages.push({ text: `"${f.name}" es muy grande (${Math.round(f.size / 1048576)} MB): abrirlo en el navegador puede tardar o agotar la memoria. Si falla, descomprímelo y sube los archivos sueltos.`, kind: 'warn' });
      const out: InputItem[] = [];
      const skipped: string[] = [];
      try {
        await expandOne(f, f.name, relDir(f), kinds, 0, out, skipped);
      } catch (err) {
        messages.push({ text: zipError(f.name, err), kind: 'error' });
        continue;
      }
      items.push(...out);
      const what = kinds.image && kinds.video ? 'imágenes ni videos' : kinds.video ? 'videos' : 'imágenes';
      if (!out.length)
        messages.push({ text: `"${f.name}" no trae ${what} que se puedan revisar aquí${skipped.length ? ` (trae: ${skipped.slice(0, 5).join(', ')}${skipped.length > 5 ? '…' : ''})` : ''}.`, kind: 'error' });
      else if (skipped.length) messages.push({ text: `Del ZIP se tomaron ${out.length} pieza(s); se omitieron ${skipped.length} archivo(s) que no son ${what.replace(' ni ', ' o ')}: ${skipped.slice(0, 4).join(', ')}${skipped.length > 4 ? '…' : ''}.`, kind: 'warn' });
    } else if ((kinds.image && isImageName(f.name, f.type)) || (kinds.video && isVideoName(f.name, f.type))) {
      const d = relDir(f);
      items.push({ file: f, path: d, folder: lastSeg(d) });
    } else if (!JUNK.test(f.name)) looseSkipped.push(f.name);
  }
  if (looseSkipped.length)
    messages.push({ text: `Se omitieron ${looseSkipped.length} archivo(s) que no son ${kinds.video && !kinds.image ? 'videos' : 'imágenes ni videos'}: ${looseSkipped.slice(0, 4).join(', ')}${looseSkipped.length > 4 ? '…' : ''}.`, kind: 'warn' });
  return { items, messages };
}

/**
 * Rutas para el ZIP de salida: se quita la carpeta común de arriba (al descomprimir, el ZIP ya crea
 * la carpeta con su nombre) y se conservan las subcarpetas con que se cargó.
 */
export function outputDirs(paths: (string | undefined)[]): { root: string; dirs: string[] } {
  const segs = paths.map((p) => (p ?? '').split('/').filter(Boolean));
  let n = 0;
  if (segs.length) {
    const first = segs[0];
    while (n < first.length && segs.every((s) => s.length > n && s[n] === first[n])) n++;
  }
  const root = segs[0]?.slice(0, n).join('/') ?? '';
  let dirs = segs.map((s) => s.slice(n).join('/'));
  // Subcarpetas solo si alguna agrupa varios artes; si cada arte venía en su propia carpeta, van todos juntos.
  const count = new Map<string, number>();
  for (const d of dirs) if (d) count.set(d, (count.get(d) ?? 0) + 1);
  if (![...count.values()].some((c) => c > 1)) dirs = dirs.map(() => '');
  return { root, dirs };
}
