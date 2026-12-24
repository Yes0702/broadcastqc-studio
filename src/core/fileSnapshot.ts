import { relDir, setRelDir } from './zipInput';
/**
 * Copia en memoria los archivos que se cargan. Si no, el navegador lee el archivo del disco cada vez
 * y falla ("NotFoundError … FileReaderSync") cuando el original deja de estar disponible: se abrió
 * desde un ZIP sin extraer, está en OneDrive/Drive sin descargar, o se movió o renombró mientras se revisaba.
 */
const MAX_COPY = 300 * 1024 * 1024;

export async function snapshotFiles(files: File[]): Promise<{ ok: File[]; failed: string[] }> {
  const ok: File[] = [];
  const failed: string[] = [];
  for (const f of files) {
    if (f.size > MAX_COPY) {
      ok.push(f);
      continue;
    }
    try {
      const copy = new File([await f.arrayBuffer()], f.name, { type: f.type, lastModified: f.lastModified });
      setRelDir(copy, relDir(f));
      ok.push(copy);
    } catch {
      failed.push(f.name);
    }
  }
  return { ok, failed };
}

/** Mensaje claro cuando el navegador ya no puede leer el archivo original. */
export function friendlyReadError(msg: string): string {
  return /NotFoundError|NotReadableError|could not be found|could not be read|FileReaderSync/i.test(msg)
    ? 'El navegador perdió acceso al archivo original (se abrió desde un ZIP sin extraer, está en la nube sin descargar, o se movió o renombró). Vuelve a cargarlo desde una carpeta del equipo.'
    : msg;
}
