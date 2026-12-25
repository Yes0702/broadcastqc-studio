import { isRealScreenMeasure, TAKEOVER_FORMATS } from './takeovers';
/**
 * Nomenclatura de entregas:  AAMMDD_CLIENTE_DESCRIPCIÓN [PANTALLA]_(ANCHOxALTO).ext
 * Ejemplo real: 261218_BOSI_20% CON ADDI SOLO HOY SANTA FE_(1153x769).jpg
 * Marcaciones abreviadas: (HH) = horizontal 1920×1080, (VV) = vertical 1080×1920.
 * Funciones puras: se pueden probar fuera del navegador.
 */

export interface ClientFormat {
  /** Pantalla, ubicación o pieza (p. ej. "SANTA FE", "TAKEOVER 1"). */
  name: string;
  width: number;
  height: number;
  uses: number;
}

export interface Client {
  id: string;
  /** Nombre comercial (p. ej. "Tigo Colombia"). */
  name: string;
  /** Código que va en el nombre del archivo (p. ej. "TIGO"). */
  code: string;
  /** Cuadros por segundo obligatorios para videos (p. ej. 15 para takeovers de KFC). */
  requiredFps?: number;
  /** Los fps obligatorios aplican solo a takeovers (arte que cubre todas las pantallas del menú: 2X1 … 8X1). */
  fpsOnlyTakeover?: boolean;
  /** Centro comercial: sus artes anuncian marcas de tiendas, así que no se alerta por marcas leídas. Sin valor = se deduce del nombre. */
  isMall?: boolean;
  /** Duraciones permitidas en segundos (vacío = cualquiera). */
  durations: number[];
  /** Usar (HH)/(VV) en lugar de 1920x1080 / 1080x1920. */
  useHHVV: boolean;
  formats: ClientFormat[];
  /** Descripciones de campaña usadas antes (aprendidas). */
  campaigns: string[];
  notes: string;
  uses: number;
  updatedAt: string;
  /** Países donde tiene pantallas (desde Broadsign). */
  countries?: string[];
  /** Cliente dividido por país: CO, EC, CL… (KFC, KFC EC, KFC CL). */
  country?: string;
}

export const HH = { width: 1920, height: 1080 };
export const VV = { width: 1080, height: 1920 };

export interface ParsedName {
  dateCode: string;
  date?: Date;
  clientCode: string;
  /** Descripción completa entre el cliente y la marcación (incluye la pantalla si la hay). */
  description: string;
  marked: { width: number; height: number; tag?: 'HH' | 'VV' };
  ext: string;
  /** La marcación no estaba entre paréntesis (se acepta con advertencia). */
  looseMarking: boolean;
}

const ILLEGAL = /[\\/:*?"<>|]+/g;

export function cleanText(s: string): string {
  return s.replace(ILLEGAL, ' ').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
}

/** Descripción del arte: sin caracteres prohibidos ni "_", respetando mayúsculas y minúsculas como las escribieron. */
export function cleanDesc(s: string): string {
  return s.replace(ILLEGAL, ' ').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function cleanCode(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9&\- ]+/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^\s+/, '')
    .toUpperCase();
}

/** Comparación sin tildes, mayúsculas ni espacios repetidos. */
/** Takeover: "TAKEOVER" o "NX1" (2X1 … 9X1, también 5*1) en el nombre. */
export function isTakeoverName(name: string): boolean {
  return /TAKE\s*-?\s*OVER|(^|[^0-9])[2-9]\s*[X*×]\s*1(?![0-9])/i.test(name);
}

/** Fps que exige el cliente para esta pieza (KFC: solo takeovers). */
/** ¿Es un centro comercial? Lo marcado en Clientes; si no, por el nombre (CC, CIMENTO, UNICENTRO, MALL, PLAZA, CENTRO COMERCIAL). */
export function isMallClient(c: Pick<Client, 'code' | 'name' | 'isMall'> | undefined): boolean {
  if (!c) return false;
  if (c.isMall !== undefined) return c.isMall;
  const t = norm(`${c.code} ${c.name}`);
  return /^(CC|CIMENTO)\b/.test(norm(c.code)) || /\b(UNICENTRO|MALL|PLAZA|CENTRO COMERCIAL|NUESTRO ?BOGOTA)\b/.test(t);
}

/** Todo takeover va a 15 fps, sea del cliente que sea. */
export const TAKEOVER_FPS = 15;

/** ¿Es takeover? Por el nombre (TAKEOVER, 2X1 … 9X1) o por una medida de arte de takeover (3412x1920, 3840x1080…). */
export function isTakeover(name: string, width?: number, height?: number, tol = 5, clientCode?: string): boolean {
  if (/TAKE\s*-?\s*OVER/i.test(name)) return true;
  // Un videowall o una LED con esa medida es una pantalla, no un takeover.
  if (width && height && isRealScreenMeasure(clientCode, width, height, tol)) return false;
  if (/\bVW\b|VIDEO\s*WALL/i.test(name.replace(/_/g, ' '))) return false;
  if (isTakeoverName(name)) return true;
  return !!width && !!height && TAKEOVER_FORMATS.some((f) => Math.abs(f.width - width) <= tol && Math.abs(f.height - height) <= tol);
}

export function requiredFpsFor(client: Pick<Client, 'requiredFps' | 'fpsOnlyTakeover' | 'code'> | undefined, name: string, width?: number, height?: number): number | undefined {
  if (isTakeover(name, width, height, 5, client?.code)) return TAKEOVER_FPS;
  if (!client?.requiredFps) return undefined;
  if (client.fpsOnlyTakeover && !isTakeoverName(name)) return undefined;
  return client.requiredFps;
}

// Las mismas cadenas (nombres de clientes) se normalizan miles de veces por pantalla: se guardan.
const normCache = new Map<string, string>();
const keyCache = new Map<string, string>();
const remember = (m: Map<string, string>, k: string, v: string) => {
  if (m.size > 20000) m.clear();
  m.set(k, v);
  return v;
};

export function norm(s: string): string {
  const hit = normCache.get(s);
  if (hit !== undefined) return hit;
  return remember(normCache, s, normRaw(s));
}

function normRaw(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/** Clave flexible para reconocer un cliente escrito de varias formas: "Droguerías Colsubsidio" = "DrogueriaColsubsidio". */
export function clientKey(s: string): string {
  const hit = keyCache.get(s);
  if (hit !== undefined) return hit;
  return remember(keyCache, s, clientKeyRaw(s));
}

function clientKeyRaw(s: string): string {
  const words = norm(s).replace(/\bC C\b/g, 'CC').split(' ');
  // "CC" (centro comercial) no distingue al cliente: CIMENTO FONTANAR = CIMENTO CC FONTANAR.
  const kept = words.filter((w) => w !== 'CC');
  return (kept.length ? kept : words).map((w) => w.replace(/S$/, '')).join('');
}

export function dateCode(d: Date): string {
  const yy = String(d.getFullYear() % 100).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yy}${mm}${dd}`;
}

export function parseDateCode(code: string): Date | undefined {
  if (!/^\d{6}$/.test(code)) return undefined;
  const yy = +code.slice(0, 2);
  const mm = +code.slice(2, 4);
  const dd = +code.slice(4, 6);
  const d = new Date(2000 + yy, mm - 1, dd);
  if (d.getMonth() !== mm - 1 || d.getDate() !== dd) return undefined;
  return d;
}

export function formatDateEs(d: Date): string {
  return d.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function splitExt(filename: string): { base: string; ext: string } {
  const m = /^(.*)\.([A-Za-z0-9]{2,5})$/.exec(filename);
  return m ? { base: m[1], ext: m[2].toLowerCase() } : { base: filename, ext: '' };
}

export function markingText(w: number, h: number, useHHVV: boolean, tolerance: number): string {
  if (useHHVV && withinTolerance(w, h, HH.width, HH.height, tolerance)) return 'HH';
  if (useHHVV && withinTolerance(w, h, VV.width, VV.height, tolerance)) return 'VV';
  return `${w}x${h}`;
}

export function buildName(p: { date: Date; clientCode: string; description: string; screen?: string; marking: string; ext: string }): string {
  const desc = [cleanDesc(p.description), p.screen ? cleanText(p.screen) : ''].filter(Boolean).join(' ');
  return `${dateCode(p.date)}_${cleanCode(p.clientCode).trim()}_${desc}_(${p.marking})${p.ext ? `.${p.ext.toLowerCase()}` : ''}`;
}

export function parseName(filename: string): ParsedName | null {
  const { base, ext } = splitExt(filename.split('/').pop() ?? filename);
  // Formato estricto: ..._(1153x769) o ..._(HH)
  let m = /^(\d{6})_([^_]+)_(.+?)_\(\s*(?:(\d{2,5})\s*[xX×]\s*(\d{2,5})|(HH|VV))\s*\)\s*$/i.exec(base);
  let loose = false;
  if (!m) {
    // Formato flexible: ..._1153x769 o ..._HH (sin paréntesis)
    m = /^(\d{6})_([^_]+)_(.+?)_\s*(?:(\d{2,5})\s*[xX×]\s*(\d{2,5})|(HH|VV))\s*$/i.exec(base);
    loose = !!m;
  }
  if (!m) return null;
  const tag = m[6]?.toUpperCase() as 'HH' | 'VV' | undefined;
  const marked = tag ? { ...(tag === 'HH' ? HH : VV), tag } : { width: +m[4], height: +m[5] };
  return {
    dateCode: m[1],
    date: parseDateCode(m[1]),
    clientCode: m[2].trim().toUpperCase(),
    description: m[3].trim(),
    marked,
    ext,
    looseMarking: loose,
  };
}

/** Intenta reconocer partes útiles en un nombre libre (fecha, dimensiones, pantalla). */
export function guessFromFreeName(filename: string): { width?: number; height?: number; tag?: 'HH' | 'VV' } {
  const { base } = splitExt(filename);
  const dims = /(\d{3,5})\s*[xX×]\s*(\d{3,5})/.exec(base);
  if (dims) return { width: +dims[1], height: +dims[2] };
  if (/\(HH\)|_HH\b/i.test(base)) return { ...HH, tag: 'HH' };
  if (/\(VV\)|_VV\b/i.test(base)) return { ...VV, tag: 'VV' };
  return {};
}

export function withinTolerance(w: number, h: number, mw: number, mh: number, tol: number): boolean {
  return Math.abs(w - mw) <= tol && Math.abs(h - mh) <= tol;
}

/** Formatos del cliente que coinciden con las medidas reales (±tolerancia), del más cercano al más lejano. */
export function matchFormats(formats: ClientFormat[], w: number, h: number, tol: number): ClientFormat[] {
  return formats
    .filter((f) => withinTolerance(w, h, f.width, f.height, tol))
    .sort((a, b) => Math.abs(a.width - w) + Math.abs(a.height - h) - (Math.abs(b.width - w) + Math.abs(b.height - h)) || b.uses - a.uses);
}

/** Busca un nombre de pantalla conocido dentro de un texto (nombre original o descripción). */
/** Formato que es solo una medida (sin pantalla ni ubicación): "HH", "VV", "1000x800". */
export function isMeasureOnly(f: { name: string }): boolean {
  return !f.name.trim() || /^(HH|VV|\d{2,5}\s*X\s*\d{2,5})$/i.test(norm(f.name));
}

/** Etiqueta de una medida sin nombre: HH, VV o 1000x800. */
export function measureLabel(w: number, h: number, useHHVV = true): string {
  if (useHHVV && w === HH.width && h === HH.height) return 'HH';
  if (useHHVV && w === VV.width && h === VV.height) return 'VV';
  return `${w}x${h}`;
}

/** Solo los formatos que tienen nombre de pantalla, ubicación o referencia. */
export function namedFormats(formats: ClientFormat[]): ClientFormat[] {
  return formats.filter((f) => !isMeasureOnly(f));
}

export function findScreenInText(text: string, formats: ClientFormat[]): ClientFormat | undefined {
  const t = ` ${norm(text)} `;
  return namedFormats(formats)
    .sort((a, b) => b.name.length - a.name.length)
    .find((f) => f.name && t.includes(` ${norm(f.name)} `));
}

/** Separa la pantalla del final de la descripción si coincide con un formato conocido. */
export function splitScreen(description: string, formats: ClientFormat[]): { campaign: string; screen?: ClientFormat } {
  const d = norm(description);
  const hit = namedFormats(formats)
    .sort((a, b) => b.name.length - a.name.length)
    .find((f) => f.name && (d === norm(f.name) || d.endsWith(` ${norm(f.name)}`)));
  if (!hit) return { campaign: description.trim() };
  const words = norm(hit.name).split(' ').length;
  const campaign = description.trim().split(/\s+/).slice(0, -words).join(' ');
  return { campaign, screen: hit };
}

/** Registra lo aprendido de una entrega: campaña y pantallas/medidas nuevas. */
export function learn(client: Client, campaign: string | undefined, screens: { name: string; width: number; height: number }[]): Client {
  const formats = client.formats.map((f) => ({ ...f }));
  for (const s of screens) {
    const name = cleanText(s.name) || measureLabel(s.width, s.height, client.useHHVV);
    if (isMeasureOnly({ name })) {
      // Una medida sin nombre: basta con que el cliente ya tenga esas dimensiones.
      const same = formats.find((f) => f.width === s.width && f.height === s.height);
      if (same) same.uses += 1;
      else formats.push({ name: measureLabel(s.width, s.height, client.useHHVV), width: s.width, height: s.height, uses: 1 });
      continue;
    }
    const existing = formats.find((f) => norm(f.name) === norm(name));
    if (existing) existing.uses += 1;
    else formats.push({ name, width: s.width, height: s.height, uses: 1 });
  }
  // Las campañas no se guardan: solo se aprenden medidas.
  void campaign;
  return { ...client, formats, campaigns: [], uses: client.uses + 1, updatedAt: new Date().toISOString() };
}

/**
 * Nombre general de la campaña para el ZIP: AAMMDD_CLIENTE_CAMPAÑA.
 * Toma la fecha y el cliente más repetidos, y de la descripción las palabras que comparten
 * todas las piezas de ese cliente ("Navidad Pantalla 1" y "Navidad Pantalla 2" → "Navidad").
 */
export function campaignTitle(items: { dateCode?: string; clientCode?: string; campaign?: string }[], fallback?: string): string {
  const ok = items.filter((i) => i.dateCode && i.clientCode);
  const most = (list: string[]) => {
    const m = new Map<string, number>();
    for (const x of list) m.set(x, (m.get(x) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  if (!ok.length) {
    const f = fallback?.replace(ILLEGAL, ' ').replace(/\s+/g, ' ').trim();
    if (f && !/^entrega$/i.test(f)) return f;
    const d = new Date();
    return `artes_${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  }
  const client = most(ok.map((i) => i.clientCode!.toUpperCase()))!;
  const mine = ok.filter((i) => i.clientCode!.toUpperCase() === client);
  const date = most(mine.map((i) => i.dateCode!))!;
  const words = mine.map((i) => (i.campaign ?? '').replace(/[_]+/g, ' ').split(/\s+/).filter(Boolean));
  let common: string[] = [];
  if (words.every((w) => w.length)) {
    for (let k = 0; k < words[0].length; k++) {
      const w = words[0][k];
      if (words.every((x) => x[k] && x[k].toUpperCase() === w.toUpperCase())) common.push(w);
      else break;
    }
  }
  // Palabras genéricas al final ("Navidad Pantalla 1/2" → "Navidad").
  while (common.length > 1 && /^(pantalla|pantallas|pieza|piezas|cara|caras|parte|version|versión|v\d*|\d+|[a-z])$/i.test(common[common.length - 1])) common.pop();
  // Sin palabras comunes: la descripción que más se repite, si es de más de la mitad de las piezas.
  if (!common.length) {
    const top = most(mine.map((i) => (i.campaign ?? '').trim()).filter(Boolean));
    if (top && mine.filter((i) => (i.campaign ?? '').trim() === top).length * 2 > mine.length) common = [top];
  }
  const camp = cleanDesc(common.join(' ')).replace(/[\s-]+$/, '');
  return camp ? `${date}_${client}_${camp}` : `${date}_${client}`;
}
