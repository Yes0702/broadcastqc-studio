/**
 * Importa pantallas y medidas desde una parrilla en Excel (.xlsx) o CSV.
 * Reconoce dos formas comunes:
 *  A) Nombres de Broadsign con la medida adentro: "INS_BOG_Droguerias Colsubsidio_Calle 100_LED 2X2 (512x512)".
 *  B) Tablas con una columna "RESOLUCIÓN" (p. ej. "1080 x 1920") y columnas de tienda / pantalla / ubicación.
 */
import JSZip from 'jszip';
import { decodeText, explicitSize, parseCSV, splitUnitName } from './broadsign';
import { cleanText, norm } from './naming';

export interface Sheet {
  name: string;
  rows: string[][];
}

const xmlText = (s: string) =>
  s
    .replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&amp;/g, '&');

function colIndex(ref: string): number {
  const letters = ref.replace(/\d+/g, '');
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Lector mínimo de .xlsx (texto de las celdas de cada hoja); no necesita librerías extra. */
export async function readXlsx(data: ArrayBuffer): Promise<Sheet[]> {
  const zip = await JSZip.loadAsync(data);
  const read = async (p: string) => (await zip.file(p)?.async('string')) ?? '';
  const shared = [...(await read('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xmlText(m[1]));
  const wb = await read('xl/workbook.xml');
  const rels = await read('xl/_rels/workbook.xml.rels');
  const relMap = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [m[0].match(/Id="([^"]+)"/)?.[1], m[0].match(/Target="([^"]+)"/)?.[1]]));
  const sheets: Sheet[] = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = xmlText(m[0].match(/name="([^"]*)"/)?.[1] ?? 'Hoja');
    const rid = m[0].match(/r:id="([^"]+)"/)?.[1];
    let target = relMap.get(rid) ?? '';
    target = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.?\//, '')}`;
    const xml = await read(target);
    const rows: string[][] = [];
    for (const r of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const rowNum = Number(r[0].match(/\br="(\d+)"/)?.[1] ?? rows.length + 1) - 1;
      const cells: string[] = [];
      for (const c of (r[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1];
        const ref = attrs.match(/r="([A-Z]+\d+)"/)?.[1];
        const t = attrs.match(/t="([^"]+)"/)?.[1];
        const body = c[2] ?? '';
        const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        let text = '';
        if (t === 's' && v !== undefined) text = shared[+v] ?? '';
        else if (t === 'inlineStr') text = xmlText(body.match(/<is>([\s\S]*?)<\/is>/)?.[1] ?? '');
        else if (v !== undefined) text = xmlText(v);
        if (text) cells[ref ? colIndex(ref) : cells.length] = text.replace(/\s+/g, ' ').trim();
      }
      rows[rowNum] = Array.from(cells, (x) => x ?? '');
    }
    sheets.push({ name, rows: Array.from(rows, (x) => x ?? []) });
  }
  return sheets;
}

export async function readSheetFile(file: File): Promise<Sheet[]> {
  const buf = await file.arrayBuffer();
  if (/\.xlsx$/i.test(file.name)) return readXlsx(buf);
  if (/\.xls$/i.test(file.name)) throw new Error('Formato .xls antiguo: guárdalo como .xlsx o CSV desde Excel.');
  return [{ name: file.name.replace(/\.[^.]+$/, ''), rows: parseCSV(decodeText(buf)) }];
}

export interface FoundScreen {
  /** Nombre corto para el cliente (tienda + pantalla). */
  name: string;
  width: number;
  height: number;
  /** Texto original de donde salió. */
  source: string;
  /** Cliente que aparece en el nombre de Broadsign (si lo hay). */
  clientHint?: string;
}

export interface SheetScreens {
  sheet: string;
  screens: FoundScreen[];
}

const DIMS_RE = /\(?\s*\d{2,5}\s*[xX×]\s*\d{2,5}\s*\)?/g;

/** "INS_BOG_Droguerias Colsubsidio_Calle 100_LED 2X2 (512x512)" → CALLE 100 LED 2X2 · 512×512 */
function fromUnitNames(text: string): FoundScreen[] {
  if (!text.includes('_')) return [];
  // Una celda puede traer varias pantallas pegadas ("…_LED 400x800 INS_CAL_…" o "… a INS_…").
  return text
    .split(/\s+(?:a\s+|y\s+|\/\s*)?(?=[A-Z]{2,5}_[A-Z]{2,5}_)/)
    .map((t) => fromUnitName(t.trim()))
    .filter((x): x is FoundScreen => !!x);
}

function fromUnitName(first: string): FoundScreen | undefined {
  if (!first.includes('_')) return undefined;
  const dims = explicitSize(first);
  if (!dims) return undefined;
  const parts = first.split('_').map((p) => p.trim()).filter(Boolean);
  const clientHint = parts.length >= 4 && /^[A-Z]{2,5}$/i.test(parts[0]) ? parts[2] : undefined;
  const { store, layout } = splitUnitName(first);
  let name = `${store} ${layout}`.replace(DIMS_RE, ' ');
  if (clientHint) name = name.replace(new RegExp(clientHint.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ');
  name = cleanText(name);
  return { name: name || cleanText(first.replace(DIMS_RE, ' ')), ...dims, source: first, clientHint };
}

/** Busca pantallas en todas las hojas. */
export function extractScreens(sheets: Sheet[]): SheetScreens[] {
  const out: SheetScreens[] = [];
  for (const sh of sheets) {
    const found = new Map<string, FoundScreen>();
    const add = (s: FoundScreen) => {
      const k = `${norm(s.name)}|${s.width}x${s.height}`;
      if (!found.has(k)) found.set(k, s);
    };
    // B) Tabla con columna RESOLUCIÓN.
    let resCol = -1;
    let nameCols: number[] = [];
    sh.rows.forEach((row) => {
      const ri = row.findIndex((c) => /^RESOLUCI[OÓ]N/i.test(c));
      if (ri >= 0) {
        resCol = ri;
        nameCols = row.map((c, i) => (/TIENDA|PANTALLA|UBICACI|PUNTO|NOMBRE/i.test(c) && i !== ri ? i : -1)).filter((i) => i >= 0);
        return;
      }
      if (resCol >= 0) {
        const dims = explicitSize(row[resCol] ?? '');
        const label = nameCols.map((i) => row[i]).filter(Boolean).join(' ');
        if (dims && label && !fromUnitNames(label).length) add({ name: cleanText(label), ...dims, source: label });
      }
    });
    // A) Nombres de Broadsign con medida en cualquier celda.
    sh.rows.forEach((row) => row.forEach((c) => c && fromUnitNames(c).forEach(add)));
    if (found.size) out.push({ sheet: sh.name, screens: [...found.values()] });
  }
  return out;
}
