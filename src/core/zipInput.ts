import JSZip from 'jszip';
import { isImageName, isVideoName } from './mediaInfo';

export interface InputItem {
  file: File;
  /** Carpeta donde venía dentro del ZIP (o el nombre del ZIP). */
  folder?: string;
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

async function expandOne(zipFile: Blob, zipName: string, kinds: { image: boolean; video: boolean }, depth: number, out: InputItem[], skipped: string[]): Promise<void> {
  const zip = await JSZip.loadAsync(zipFile);
  const entries = Object.values(zip.files).filter((e) => !e.dir && !/(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini)/i.test(e.name));
  for (const e of entries) {
    const parts = e.name.split('/');
    const name = parts.pop() ?? e.name;
    // ZIP dentro del ZIP (pasa cuando comprimen una carpeta que ya traía un ZIP).
    if (/\.zip$/i.test(name) && depth < 2) {
      await expandOne(await e.async('blob'), name, kinds, depth + 1, out, skipped);
      continue;
    }
    const ok = (kinds.image && isImageName(name)) || (kinds.video && isVideoName(name));
    if (!ok) {
      skipped.push(name);
      continue;
    }
    const blob = await e.async('blob');
    out.push({ file: new File([blob], name, { type: mimeOf(name) }), folder: parts.pop() ?? zipName.replace(/\.zip$/i, '') });
  }
}

/**
 * Archivos cargados → piezas. Los ZIP se abren (también un ZIP dentro de otro) y se toman las imágenes
 * y/o videos según la pestaña. Devuelve los avisos para mostrar.
 */
export async function expandInputs(files: File[], kinds: { image: boolean; video: boolean }): Promise<{ items: InputItem[]; messages: { text: string; kind: 'warn' | 'error' }[] }> {
  const items: InputItem[] = [];
  const messages: { text: string; kind: 'warn' | 'error' }[] = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name) || /zip/.test(f.type)) {
      if (f.size > ZIP_WARN_BYTES) messages.push({ text: `"${f.name}" es muy grande (${Math.round(f.size / 1048576)} MB): abrirlo en el navegador puede tardar o agotar la memoria. Si falla, descomprímelo y sube los archivos sueltos.`, kind: 'warn' });
      const out: InputItem[] = [];
      const skipped: string[] = [];
      try {
        await expandOne(f, f.name, kinds, 0, out, skipped);
      } catch (err) {
        messages.push({ text: zipError(f.name, err), kind: 'error' });
        continue;
      }
      items.push(...out);
      const what = kinds.image && kinds.video ? 'imágenes ni videos' : kinds.video ? 'videos' : 'imágenes';
      if (!out.length)
        messages.push({ text: `"${f.name}" no trae ${what} que se puedan revisar aquí${skipped.length ? ` (trae: ${skipped.slice(0, 5).join(', ')}${skipped.length > 5 ? '…' : ''})` : ''}.`, kind: 'error' });
      else if (skipped.length) messages.push({ text: `Del ZIP se tomaron ${out.length} pieza(s); se omitieron ${skipped.length} archivo(s) que no son ${what.replace(' ni ', ' o ')}: ${skipped.slice(0, 4).join(', ')}${skipped.length > 4 ? '…' : ''}.`, kind: 'warn' });
    } else if ((kinds.image && isImageName(f.name, f.type)) || (kinds.video && isVideoName(f.name, f.type))) items.push({ file: f });
    else messages.push({ text: `"${f.name}" no es ${kinds.video && !kinds.image ? 'un video' : 'una imagen o video'}: se omitió.`, kind: 'warn' });
  }
  return { items, messages };
}
