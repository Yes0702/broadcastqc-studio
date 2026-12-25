import { COLOMBIA_CODE, COUNTRY_NAMES, SPLIT_ALIASES, SPLIT_BY_COUNTRY } from './countries';
const norm1 = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
// Estado de la red: lee el "Network Status Report" de Broadsign (PDF) o un CSV y arma el tablero.
// Todo se procesa en el navegador; el último reporte se guarda en este equipo (IndexedDB).

export type NetLevel = 'habitual' | 'alerta' | 'critico';

export interface NetPlayer {
  id: string;
  name: string;
  status: string; // Online | Missing in Action | Offline
  lastPoll: string;
  /** Minutos desde el último reporte (null si nunca reportó o no se pudo leer). */
  lastMin: number | null;
  nextPoll: string;
  version: string;
  ip: string;
  country: string;
  client: string;
  /** Carpeta del player en Broadsign (sitio), y ruta completa. */
  site: string;
  path: string;
}

export interface NetReport {
  fileName: string;
  source: 'pdf' | 'csv';
  generatedOn: string;
  loadedAt: number;
  /** De dónde salió: subido en este equipo o tomado de la carpeta compartida (versión OneDrive). */
  origin?: 'equipo' | 'carpeta';
  /** Resumen que trae el propio PDF (si viene). */
  summary?: { mia: number; online: number; offline: number; health: number };
  players: NetPlayer[];
}

export interface NetThresholds {
  /** Sin reportar más de estas horas → Alerta (si no está en línea). */
  alertHours: number;
  /** Sin reportar más de estos días → Crítico. */
  criticalDays: number;
}

export const DEFAULT_THRESHOLDS: NetThresholds = { alertHours: 2, criticalDays: 3 };

/** "3 days, 9 hours and 25 minutes ago" → minutos (negativo si es "from now"). */
export function pollMinutes(text: string): number | null {
  const t = text.toLowerCase();
  if (!t.trim() || /never|nunca/.test(t)) return null;
  let m = 0;
  let any = false;
  const add = (re: RegExp, k: number) => {
    const r = t.match(re);
    if (r) {
      m += parseFloat(r[1]) * k;
      any = true;
    }
  };
  add(/(\d+)\s*(?:years?|años?)/, 525600);
  add(/(\d+)\s*(?:months?|mes(?:es)?)/, 43200);
  add(/(\d+)\s*(?:weeks?|semanas?)/, 10080);
  add(/(\d+)\s*(?:days?|d[ií]as?)/, 1440);
  add(/(\d+)\s*(?:hours?|horas?)/, 60);
  add(/(\d+)\s*(?:minutes?|minutos?)/, 1);
  add(/(\d+)\s*(?:seconds?|segundos?)/, 1 / 60);
  if (!any) {
    if (/just now|ahora/.test(t)) return 0;
    return null;
  }
  return /from now|dentro de/.test(t) ? -m : m;
}

export function levelOf(p: NetPlayer, th: NetThresholds): NetLevel {
  if (/^online$/i.test(p.status)) return 'habitual';
  const min = p.lastMin ?? Infinity;
  if (min >= th.criticalDays * 1440) return 'critico';
  if (min >= th.alertHours * 60) return 'alerta';
  return 'habitual';
}

export const LEVEL_LABEL: Record<NetLevel, string> = { habitual: 'Habitual', alerta: 'Alerta', critico: 'Crítico' };

export function statusEs(s: string): string {
  if (/^online$/i.test(s)) return 'En línea';
  if (/missing/i.test(s)) return 'Missing in Action';
  if (/^offline$/i.test(s)) return 'Offline';
  return s || '—';
}

/** "3 días 9 h" a partir de minutos. */
export function agoEs(min: number | null): string {
  if (min == null) return 'Nunca';
  if (min < 1) return 'un momento';
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = Math.round(min % 60);
  if (d) return `${d} d ${h} h`;
  if (h) return `${h} h ${m} min`;
  return `${m} min`;
}

// ---------- Carpeta → país y cliente ----------
/** Carpetas que agrupan varios clientes (DEGASA en Chile: KFC, WENDYS y CHINA WOK): el cliente es la carpeta de adentro. */
const HOLDERS = new Set(['DEGASA']);

const GENERIC = new Set([
  '(ROOT)',
  'RED ENMEDIO',
  'INSTITUCIONAL',
  'NETWORK',
  'CLIENTES ACTIVOS',
  'NETWORK ACTIVOS',
  'CLIENTES INACTIVOS',
  'NETWORK INACTIVOS',
  'MEXICO CLIENTES',
  'CLIENTES',
  'EVENTOS',
]);
const COUNTRIES = new Set([
  'COLOMBIA',
  'CHILE',
  'ECUADOR',
  'PERU',
  'PERÚ',
  'MEXICO',
  'MÉXICO',
  'PANAMA',
  'PANAMÁ',
  'GUATEMALA',
  'COSTA RICA',
  'BOLIVIA',
  'ARGENTINA',
  'URUGUAY',
  'PARAGUAY',
  'VENEZUELA',
  'REPUBLICA DOMINICANA',
  'EL SALVADOR',
  'HONDURAS',
  'ESTADOS UNIDOS',
  'USA',
]);

/** "TRIANGULO in BOG : TERPEL : CLIENTES ACTIVOS : INSTITUCIONAL : COLOMBIA : RED ENMEDIO : (Root)" */
export function folderInfo(folderLine: string): { site: string; country: string; client: string; path: string } {
  const raw = folderLine
    .replace(/\s+/g, ' ')
    .replace(/^Folder\s+/i, '')
    .trim();
  const i = raw.indexOf(' in ');
  const site = (i >= 0 ? raw.slice(0, i) : raw).trim();
  const rest = i >= 0 ? raw.slice(i + 4) : '';
  // De la raíz hacia adentro: (Root) > RED ENMEDIO > COLOMBIA > INSTITUCIONAL > CLIENTES ACTIVOS > TERPEL > BOG > TRIANGULO
  const segs = [site, ...rest.split(' : ').map((s) => s.trim())].filter(Boolean).reverse();
  let country = '';
  let client = '';
  let holder = '';
  for (const s of segs) {
    const u = s.toUpperCase();
    if (GENERIC.has(u)) continue;
    if (HOLDERS.has(u) && !holder) {
      holder = s;
      continue;
    }
    if (!country && COUNTRIES.has(u)) {
      country = s;
      continue;
    }
    client = s;
    break;
  }
  // Dentro de DEGASA, un player suelto (sin carpeta de cliente) queda en DEGASA.
  if (holder && (!client || client === site)) client = client && client !== site ? client : holder;
  let name = (client || site).replace(/_+/g, ' ').trim();
  // Clientes separados por país (KFC EC, KFC CL): igual que en el nombre de los artes.
  const cc = Object.entries(COUNTRY_NAMES).find(([, n]) => norm1(n) === norm1(country))?.[0];
  let up = name.toUpperCase();
  // La carpeta ya trae el país escrito ("TENNIS ECUADOR", "JUAN VALDEZ ECUADOR"): se quita para ponerlo como código.
  if (cc) {
    const tail = ` ${norm1(COUNTRY_NAMES[cc])}`;
    const bare = norm1(up).endsWith(tail) ? norm1(up).slice(0, -tail.length) : '';
    if (bare && (SPLIT_BY_COUNTRY[bare] || SPLIT_ALIASES[bare])) up = bare;
  }
  const splitCodeOf = SPLIT_BY_COUNTRY[up] ? up : SPLIT_ALIASES[up];
  if (cc && cc !== 'CO' && splitCodeOf && SPLIT_BY_COUNTRY[splitCodeOf].includes(cc)) name = `${up} ${cc}`;
  else if (cc === 'CO' && splitCodeOf && COLOMBIA_CODE[splitCodeOf]) name = `${up} ${COLOMBIA_CODE[splitCodeOf]}`;
  return { site, country, client: name, path: segs.join(' › ') };
}

const COUNTRY_CODE: Record<string, string> = { COL: 'COLOMBIA', CHI: 'CHILE', ECU: 'ECUADOR', PER: 'PERU', MEX: 'MEXICO', PAN: 'PANAMA', GUA: 'GUATEMALA' };

// ---------- PDF ----------
export interface PdfItem {
  s: string;
  x: number;
  y: number;
  /** Ancho del texto (para ubicar títulos que vienen pegados: "Next Expected Poll Version"). */
  w?: number;
}

// Primera palabra de cada título (los títulos pueden venir en 1, 2 o 3 renglones, o pegados entre sí).
const COLS: [key: keyof NetPlayer | 'skip', re: RegExp][] = [
  ['skip', /\bPrimary\b/gi],
  ['skip', /\bSecondary\b/gi],
  ['skip', /\bCustom\b/gi],
  ['ip', /\bPrivate\b/gi],
  ['name', /\bPlayer\b(?!\s*ID)/gi],
  ['status', /\bStatus\b/gi],
  ['lastPoll', /\bLast\b/gi],
  ['nextPoll', /\bNext\b/gi],
  ['version', /\bVersion\b/gi],
];

/** Convierte las páginas del PDF (texto con posición) en players. */
export function parsePdfPages(pages: PdfItem[][]): Omit<NetReport, 'fileName' | 'loadedAt'> {
  const players: NetPlayer[] = [];
  let summary: NetReport['summary'];
  let generatedOn = '';
  let folder = { site: '', country: '', client: '', path: '' };
  let cols: { key: string; x: number }[] = [];

  for (const items0 of pages) {
    const items = items0.filter((it) => it.s.trim()).sort((a, b) => b.y - a.y || a.x - b.x);

    // Resumen de la primera página.
    const val = (label: RegExp) => {
      const l = items.find((it) => label.test(it.s));
      if (!l) return undefined;
      const v = items.find((it) => it !== l && Math.abs(it.y - l.y) < 2 && it.x > l.x);
      return v?.s.trim();
    };
    if (!summary) {
      const mia = val(/^MIA Players/i);
      const on = val(/^Online Players/i);
      if (mia && on) summary = { mia: +mia || 0, online: +on || 0, offline: +(val(/^Offline Players/i) ?? 0) || 0, health: parseFloat(val(/^Network Health/i) ?? '0') || 0 };
      generatedOn = val(/^Generated On/i) ?? generatedOn;
    }

    // Líneas de carpeta (pueden partirse en dos renglones).
    const folderYs: number[] = [];
    const used = new Set<PdfItem>();
    const folders: { y: number; info: typeof folder }[] = [];
    for (let k = 0; k < items.length; k++) {
      const it = items[k];
      if (!/^Folder\s/.test(it.s) || used.has(it)) continue;
      let text = it.s;
      used.add(it);
      let lastY = it.y;
      while (!/\(Root\)\s*$/.test(text)) {
        const nxt = items.find((o) => !used.has(o) && Math.abs(o.x - it.x) < 3 && o.y < lastY && lastY - o.y < 14);
        if (!nxt) break;
        used.add(nxt);
        text += (/[:\s]$/.test(text) || /^[:\s]/.test(nxt.s) ? '' : ' ') + nxt.s;
        lastY = nxt.y;
      }
      folders.push({ y: it.y, info: folderInfo(text) });
      folderYs.push(it.y);
    }

    // Encabezados de tabla: "Player ID" marca la fila; las columnas se toman de los títulos de esa franja.
    const headers = items.filter((it) => /^Player ID$/i.test(it.s.trim()));
    const tables = headers.map((h) => {
      const band = items.filter((it) => Math.abs(it.y - h.y) <= 10 && it !== h);
      const c: { key: string; x: number }[] = [{ key: 'id', x: h.x }];
      for (const [key, re] of COLS) {
        let best: number | undefined;
        for (const it of band) {
          const t = it.s.trim();
          for (const m of t.matchAll(re)) {
            // Si el título viene pegado a otro, se calcula dónde empieza dentro del texto.
            const x = m.index === 0 || !it.w ? it.x : it.x + (it.w * (m.index ?? 0)) / t.length;
            if (x > h.x + 10 && (best === undefined || x < best)) best = x;
          }
        }
        if (best !== undefined) c.push({ key, x: best });
      }
      return { y: h.y, cols: c.sort((a, b) => a.x - b.x) };
    });

    // Límites: cada tabla va desde su encabezado hasta la siguiente carpeta o encabezado.
    const marks = [...tables.map((t) => ({ y: t.y, t })), ...folders.map((f) => ({ y: f.y, f }))].sort((a, b) => b.y - a.y);
    // Sin encabezado en la página: sigue la tabla de la página anterior.
    let curTop = Infinity;
    const segments: { top: number; bottom: number; cols: typeof cols; folder: typeof folder }[] = [];
    let curCols = cols;
    let curFolder = folder;
    for (const m of marks) {
      if (curCols.length && curTop !== Infinity) segments.push({ top: curTop, bottom: m.y, cols: curCols, folder: curFolder });
      else if (curCols.length && curTop === Infinity) segments.push({ top: Infinity, bottom: m.y, cols: curCols, folder: curFolder });
      if ('t' in m && m.t) {
        curCols = m.t.cols;
        curTop = m.y - 10; // debajo de los títulos (que pueden ir en dos o tres renglones)
      } else if ('f' in m && m.f) {
        curFolder = m.f.info;
        curCols = [];
        curTop = Infinity;
      }
    }
    if (curCols.length) segments.push({ top: curTop, bottom: -Infinity, cols: curCols, folder: curFolder });
    cols = curCols;
    folder = curFolder;

    for (const seg of segments) {
      const inSeg = items.filter((it) => !used.has(it) && it.y < seg.top && it.y > seg.bottom);
      const idCol = seg.cols.find((c) => c.key === 'id');
      if (!idCol) continue;
      const anchors = inSeg.filter((it) => Math.abs(it.x - idCol.x) < 3 && /^\d{5,}$/.test(it.s.trim())).sort((a, b) => b.y - a.y);
      if (!anchors.length) continue;
      const rows = anchors.map((a) => ({ y: a.y, cells: new Map<string, PdfItem[]>() }));
      for (const it of inSeg) {
        // Fila: el ancla más cercana en altura (los textos partidos quedan arriba y abajo del número).
        let best = rows[0];
        for (const r of rows) if (Math.abs(r.y - it.y) < Math.abs(best.y - it.y)) best = r;
        if (Math.abs(best.y - it.y) > 30) continue; // celdas de hasta 6 renglones ("86 days, 8 hours…")
        // Columna: la que empieza a la izquierda más cerca del texto.
        let col = seg.cols[0];
        for (const c of seg.cols) if (c.x <= it.x + 2) col = c;
        const arr = best.cells.get(col.key) ?? [];
        arr.push(it);
        best.cells.set(col.key, arr);
      }
      for (const r of rows) {
        const get = (k: string) =>
          (r.cells.get(k) ?? [])
            .sort((a, b) => b.y - a.y || a.x - b.x)
            .map((i) => i.s.trim())
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
        // Pocas filas traen textos pegados entre columnas ("… VT Missing in Action", "Missing in Action 41 minutes ago").
        let name = get('name');
        let status = get('status');
        let lastPoll = get('lastPoll');
        const ST = /(Missing in Action|Online|Offline)/;
        if (!status) {
          const m = name.match(/\s(Missing in Action|Online|Offline)$/);
          if (m) {
            status = m[1];
            name = name.slice(0, -m[0].length).trim();
          }
        } else if (ST.test(status) && status.replace(ST, '').trim()) {
          const rest = status.replace(ST, '').trim();
          status = status.match(ST)![1];
          if (!lastPoll) lastPoll = rest;
        }
        // Sin país en la carpeta (p. ej. EVENTOS): se toma del nombre del player (…_COL_…).
        const country = seg.folder.country || countryFromName(name);
        players.push({
          id: get('id'),
          name,
          status,
          lastPoll,
          lastMin: pollMinutes(lastPoll),
          nextPoll: get('nextPoll'),
          version: get('version').replace(/-\s+/, '-'),
          ip: get('ip'),
          country,
          client: seg.folder.client,
          site: seg.folder.site,
          path: seg.folder.path,
        });
      }
    }
  }
  return { source: 'pdf', generatedOn, summary, players };
}

export async function readNetworkPdf(file: File, onProgress?: (p: number) => void): Promise<NetReport> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const worker = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages: PdfItem[][] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const pg = await doc.getPage(n);
    const tc = await pg.getTextContent();
    pages.push(tc.items.flatMap((it) => ('str' in it ? [{ s: it.str, x: Math.round(it.transform[4] * 10) / 10, y: Math.round(it.transform[5] * 10) / 10, w: it.width }] : [])));
    pg.cleanup();
    onProgress?.(n / doc.numPages);
  }
  void doc.loadingTask?.destroy();
  const r = parsePdfPages(pages);
  if (!r.players.length) throw new Error('No se encontraron players en el PDF. ¿Es el "Network Status Report" de Broadsign?');
  return { ...r, fileName: file.name, loadedAt: Date.now() };
}

// ---------- CSV ----------
function splitCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : first.includes('\t') && !first.includes(',') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

/** Lee el texto del archivo: Broadsign exporta el CSV en UTF-16; otros programas en UTF-8. */
export async function readText(file: Blob): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  // UTF-16 sin BOM: la mitad de los bytes son ceros.
  let zeros = 0;
  for (let i = 1; i < Math.min(buf.length, 2000); i += 2) if (buf[i] === 0) zeros++;
  if (zeros > 400) return new TextDecoder('utf-16le').decode(buf);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

/**
 * CSV del "Network Status Report" de Broadsign (mismo contenido que el PDF):
 * resumen arriba, y por cada carpeta una fila "Folder X in …", los títulos y los players.
 * También acepta un CSV plano con una sola fila de títulos (Cliente / Carpeta opcionales).
 */
export function parseNetworkCsv(text: string, guessClient: (playerName: string) => string = () => ''): Omit<NetReport, 'fileName' | 'loadedAt'> {
  const rows = splitCsv(text.replace(/^\uFEFF/, ''));
  const players: NetPlayer[] = [];
  const sum: Record<string, string> = {};
  let folder: ReturnType<typeof folderInfo> | undefined;
  let c: Record<string, number> | undefined;
  const g = (r: string[], i: number | undefined) => (i !== undefined && i >= 0 ? (r[i] ?? '').replace(/\s+/g, ' ').trim() : '');

  for (const r of rows) {
    const first = (r[0] ?? '').replace(/\s+/g, ' ').trim();
    if (!first) continue;
    if (/^Folder\s/i.test(first)) {
      folder = folderInfo(first);
      continue;
    }
    const head = r.map((x) => x.replace(/\s+/g, ' ').trim().toLowerCase());
    if (head.some((h) => /^player\s*id$/.test(h)) && head.some((h) => /player\s*name|^nombre/.test(h))) {
      const col = (...res: RegExp[]) => head.findIndex((h) => res.some((re) => re.test(h)));
      c = {
        id: col(/^player\s*id$/),
        name: col(/^player\s*name$/, /^nombre/),
        status: col(/^status$/, /^estado$/),
        last: col(/last\s*poll/, /[uú]ltimo/),
        next: col(/next\s*expected/, /pr[oó]ximo/),
        version: col(/^version$/, /^versi[oó]n$/),
        ip: col(/private\s*ip/, /^ip/),
        client: col(/^cliente$/, /^client$/),
        folder: col(/^folder$/, /^carpeta$/, /container/),
        country: col(/^pa[ií]s$/, /^country$/),
      };
      continue;
    }
    if (!c) {
      // Resumen: "MIA Players:","1044"
      if (/:$/.test(first)) sum[first.replace(/:$/, '').toLowerCase()] = g(r, 1);
      continue;
    }
    const id = g(r, c.id);
    const name = g(r, c.name);
    if (!/^\d{3,}$/.test(id) && !name) continue;
    const folderText = g(r, c.folder);
    const fi = folderText ? (/ : |\sin\s/.test(folderText) ? folderInfo(folderText) : { site: folderText, country: '', client: '', path: folderText }) : folder;
    const lastPoll = g(r, c.last);
    players.push({
      id,
      name,
      status: g(r, c.status),
      lastPoll,
      lastMin: pollMinutes(lastPoll),
      nextPoll: g(r, c.next),
      version: g(r, c.version),
      ip: g(r, c.ip),
      country: g(r, c.country) || fi?.country || countryFromName(name),
      client: g(r, c.client) || fi?.client || guessClient(name) || '—',
      site: fi?.site ?? '',
      path: fi?.path ?? '',
    });
  }
  const n = (k: string) => parseFloat((sum[k] ?? '').replace(',', '.'));
  const summary = Number.isFinite(n('mia players')) ? { mia: n('mia players'), online: n('online players') || 0, offline: n('offline players') || 0, health: n('network health %') || 0 } : undefined;
  return { source: 'csv', generatedOn: sum['generated on'] ?? '', summary, players };
}

/** "24/12/2026 10:18 a. m." → fecha (para saber cuál reporte es más nuevo). */
export function generatedDate(r: Pick<NetReport, 'generatedOn' | 'loadedAt'>): number {
  const m = r.generatedOn.replace(/\s+/g, ' ').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})\s*([ap])?/i);
  if (!m) return r.loadedAt;
  let h = +m[4];
  const ap = m[6]?.toLowerCase();
  if (ap === 'p' && h < 12) h += 12;
  if (ap === 'a' && h === 12) h = 0;
  return new Date(+m[3], +m[2] - 1, +m[1], h, +m[5]).getTime();
}

export function countryFromName(name: string): string {
  return COUNTRY_CODE[name.match(/_(COL|CHI|ECU|PER|MEX|PAN|GUA)_/)?.[1] ?? ''] ?? '';
}

/**
 * Versión OneDrive: el servidor local entrega el reporte más reciente de la carpeta "Reporte de red".
 * En la página web no existe (responde 404) y no pasa nada.
 */
export async function fetchFolderReport(): Promise<File | undefined> {
  try {
    const res = await fetch(`./__reporte?v=${Date.now()}`, { cache: 'no-store' });
    // Solo el servidor de la versión OneDrive manda este encabezado (otro servidor podría devolver la página).
    const header = res.headers.get('X-File-Name');
    if (!res.ok || !header) return undefined;
    const name = decodeURIComponent(header);
    return new File([await res.blob()], name);
  } catch {
    return undefined;
  }
}

/** Reporte publicado con la app (el más reciente que subió el equipo de programación). */
export async function loadPublishedReport(): Promise<NetReport | undefined> {
  try {
    const res = await fetch(`./red/ultimo.json?v=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return undefined;
    const j = (await res.json()) as PublishedReport;
    return unpackReport(j);
  } catch {
    return undefined;
  }
}

/** Formato compacto para publicar: carpetas sin repetir y sin direcciones MAC. */
export interface PublishedReport {
  fileName: string;
  generatedOn: string;
  summary?: NetReport['summary'];
  folders: string[];
  rows: [id: string, name: string, status: string, lastPoll: string, nextPoll: string, version: string, ip: string, folder: number][];
}

export function packReport(r: NetReport): PublishedReport {
  const idx = new Map<string, number>();
  const folders: string[] = [];
  const rows = r.players.map((p) => {
    const key = JSON.stringify([p.site, p.country, p.client, p.path]);
    let i = idx.get(key);
    if (i === undefined) {
      i = folders.push(key) - 1;
      idx.set(key, i);
    }
    return [p.id, p.name, p.status, p.lastPoll, p.nextPoll, p.version, p.ip, i] as PublishedReport['rows'][number];
  });
  return { fileName: r.fileName, generatedOn: r.generatedOn, summary: r.summary, folders, rows };
}

export function unpackReport(j: PublishedReport): NetReport {
  const f = j.folders.map((k) => JSON.parse(k) as [string, string, string, string]);
  return {
    fileName: j.fileName,
    source: 'csv',
    generatedOn: j.generatedOn,
    loadedAt: 0,
    summary: j.summary,
    players: j.rows.map(([id, name, status, lastPoll, nextPoll, version, ip, fi]) => ({
      id,
      name,
      status,
      lastPoll,
      lastMin: pollMinutes(lastPoll),
      nextPoll,
      version,
      ip,
      site: f[fi][0],
      country: f[fi][1],
      client: f[fi][2],
      path: f[fi][3],
    })),
  };
}

// ---------- Guardar en el equipo ----------
const DB = 'bqc-network';
const STORE = 'reports';

function openDb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export async function loadReports(): Promise<{ current?: NetReport; previous?: NetReport }> {
  try {
    const db = await openDb();
    const get = (k: string) =>
      new Promise<NetReport | undefined>((res) => {
        const q = db.transaction(STORE).objectStore(STORE).get(k);
        q.onsuccess = () => res(q.result as NetReport | undefined);
        q.onerror = () => res(undefined);
      });
    return { current: await get('current'), previous: await get('previous') };
  } catch {
    return {};
  }
}

export async function saveReports(current: NetReport, previous?: NetReport): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      const st = tx.objectStore(STORE);
      st.put(current, 'current');
      if (previous) st.put(previous, 'previous');
      else st.delete('previous');
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch {
    /* sin espacio o modo privado: el tablero funciona igual, solo no se recuerda */
  }
}
