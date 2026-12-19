/**
 * Lectura del "Loop Snapshot Report" exportado desde Broadsign Control Administrator (CSV, normalmente UTF-16).
 * Broadsign no exporta la resolución en este reporte: la medida de cada frame se deduce de
 * la orientación de la pantalla (HH/VV en el nombre), el tipo de frame (P1, P2.1, Banner…)
 * y las medidas registradas del cliente. Luego se cruza con la medida escrita en el nombre de cada arte.
 */
import type { Client, ClientFormat } from './naming';
import { norm } from './naming';

export type Orientation = 'HH' | 'VV' | '?';
export type FrameKind = 'full' | 'half' | 'banner';

export interface BsAd {
  customer: string;
  adId: string;
  adName: string;
  duration: string;
}
export interface BsFrame {
  id: string;
  name: string;
  ads: BsAd[];
}
export interface BsUnit {
  id: string;
  name: string;
  city: string;
  store: string;
  layout: string;
  frames: BsFrame[];
}
export interface BsSnapshot {
  generatedOn?: string;
  snapshotFor?: string;
  units: BsUnit[];
}

/** Decodifica el archivo respetando el BOM (Broadsign exporta en UTF-16 LE). */
export function decodeText(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf.slice(0, 2));
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  // Sin BOM: si hay muchos bytes nulos es UTF-16 LE.
  const sample = new Uint8Array(buf.slice(0, 400));
  const zeros = sample.filter((x, i) => i % 2 === 1 && x === 0).length;
  if (zeros > sample.length / 4) return new TextDecoder('utf-16le').decode(buf);
  return new TextDecoder('utf-8').decode(buf);
}

/** CSV con comillas (RFC 4180) y separador , ; o tabulador. */
export function parseCSV(text: string): string[][] {
  const firstLine = text.slice(0, text.indexOf('\n') > 0 ? text.indexOf('\n') : 500);
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';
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
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => c.replace(/\u202f|\u00a0/g, ' ').trim()));
}

const LAYOUT_RE = /(\d+\s*X\s*\d+|\b[HV]{2}\b|\d{3,5}\s*X\s*\d{3,5}|LED)/i;

/** INS_BOG_JUAN VALDEZ_ZONA T_4X1 HH → ciudad BOG, tienda ZONA T, configuración 4X1 HH. */
export function splitUnitName(name: string): { city: string; store: string; layout: string } {
  const parts = name.split('_').map((p) => p.trim()).filter(Boolean);
  let li = parts.length - 1;
  while (li > 0 && !LAYOUT_RE.test(parts[li])) li--;
  while (li > 1 && LAYOUT_RE.test(parts[li - 1]) && /^[\dXHV\s]+$/i.test(parts[li - 1])) li--;
  const layout = li > 0 ? parts.slice(li).join(' ') : '';
  const body = li > 0 ? parts.slice(0, li) : parts;
  if (body.length >= 4) return { city: body[1], store: body.slice(3).join(' '), layout };
  if (body.length === 3) return { city: body[1], store: body[2], layout };
  return { city: '', store: body.join(' '), layout };
}

export function parseLoopSnapshot(text: string): BsSnapshot {
  const rows = parseCSV(text);
  const snap: BsSnapshot = { units: [] };
  let unit: BsUnit | undefined;
  let frame: BsFrame | undefined;
  let header: string[] | undefined;
  for (const r of rows) {
    const k = r[0] ?? '';
    if (!k) continue;
    if (k === 'Display Unit Id:') {
      unit = { id: r[1], name: '', city: '', store: '', layout: '', frames: [] };
      snap.units.push(unit);
      frame = undefined;
      header = undefined;
    } else if (k === 'Display Unit Name:' && unit) {
      unit.name = r[1];
      Object.assign(unit, splitUnitName(r[1]));
    } else if (k === 'Report Generated On:') snap.generatedOn = r[1];
    else if (k.startsWith('Snapshot of Content Scheduled for')) snap.snapshotFor = r[1];
    else if (k.startsWith('Estimated Play Order for Frame') && unit) {
      frame = { id: k.replace(/\D+/g, ' ').trim().split(' ').pop() ?? '', name: '', ads: [] };
      unit.frames.push(frame);
      header = undefined;
    } else if (k === 'Frame Name:' && frame) frame.name = r[1];
    else if (k === 'Slot No.') header = r;
    else if (header && frame && /^\d+$/.test(k)) {
      const col = (n: string) => r[header!.indexOf(n)] ?? '';
      const ad: BsAd = { customer: col('Customer Name'), adId: col('Ad Copy Id'), adName: col('Ad Copy Name'), duration: col('Expected Duration') };
      if (ad.adName && !frame.ads.some((a) => a.adId === ad.adId)) frame.ads.push(ad);
    }
  }
  if (!snap.units.length) throw new Error('No parece un Loop Snapshot Report de Broadsign (no se encontró "Display Unit Id").');
  return snap;
}

/** HH/HZ/HORIZONTAL = horizontal; VV/VT/VERTICAL = vertical (la última marca del nombre manda). */
export function orientationOf(unitName: string): Orientation {
  const t = unitName.toUpperCase().replace(/[_\-]+/g, ' ');
  const all = [...t.matchAll(/(?:^|[^A-Z])(HH|VV|HZ|VT|HORIZONTAL|VERTICAL)(?=[^A-Z]|$)/g)];
  if (!all.length) {
    // "4X1HH", "5x1VV": la marca va pegada a la configuración.
    const glued = [...t.matchAll(/\dX\d(HH|VV|HZ|VT)/g)];
    if (!glued.length) return '?';
    all.push(glued[glued.length - 1]);
  }
  const x = all[all.length - 1][1];
  return x === 'HH' || x === 'HZ' || x === 'HORIZONTAL' ? 'HH' : 'VV';
}

// ---------- Cliente y país de cada pantalla (según el nombre del Display Unit) ----------

const NAME_PREFIX = new Set(['INS', 'INST', 'ENM', 'EVE', 'EVENTO', 'MEX', 'LBS', 'CN', 'BTL', 'NS']);
const FOREIGN: Record<string, string> = { CL: 'Chile', CH: 'Chile', CHI: 'Chile', CHILEMEDIA: 'Chile', EC: 'Ecuador', ECU: 'Ecuador', MX: 'México', MEX: 'México', CDMX: 'México', PE: 'Perú', CR: 'Costa Rica', GDL: 'México', MTY: 'México', UIO: 'Ecuador', GYE: 'Ecuador', LIM: 'Perú', SCL: 'Chile' };
/** Códigos de ciudad o región de Colombia que aparecen antes del cliente (no son el cliente). PER = Pereira, no Perú. */
const GEO = new Set(
  'BOG PER MED MDE CAL CALI BAQ BAR BARR BQR BUC BGA CTG CART CARTG CAR CUC MNZ MAN ARM IBG VILL VIL VVC SAN STM SMR STO MNT MON CLO PAS NEI NEIVA HUI POP PEI TOL TUL TUN VAL VALL VDP YOP BOY SIN MZL SOA CHIA SM R0 R1 R2 R3 R4 AGU BUG CAQ CES CHC COL DUI ENV EYP IBA MAG MAZ MEL MET MTR NAR NVA PAL POPA QUB RCH RHC RIO SMT TIE VCIO VLL VLLV VUP STGO'.split(' '),
);

const stripAccents = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** "INS_BOG_JUAN VALDEZ_ZONA T_4X1 HH" → "JUAN VALDEZ"; "INS_R2_OLIMPICA_BAQ…" → "OLIMPICA". */
export function unitOwner(name: string): string {
  const p = name.split('_').map((x) => x.trim()).filter(Boolean);
  let i = 0;
  if (i < p.length && (NAME_PREFIX.has(p[i].toUpperCase()) || /^\d{4}$/.test(p[i]))) i++;
  if (i < p.length && NAME_PREFIX.has(p[i].toUpperCase())) i++;
  const enm = /^ENM$/i.test(p[0] ?? '');
  // SM es Santa Marta en INS_SM_KFC…, pero en ENM_BOG_SM_… es una red de Enmedio.
  while (i < p.length - 1 && !(enm && /^SM$/i.test(p[i])) && (GEO.has(stripAccents(p[i]).toUpperCase()) || FOREIGN[stripAccents(p[i]).toUpperCase()])) i++;
  // "Tiendas_Falabella" → "Tiendas Falabella" (la primera palabra sola no es el cliente).
  if (/^(TIENDAS?|CRUZ)$/i.test(p[i] ?? '') && p[i + 1]) return `${p[i]} ${p[i + 1]}`;
  return p[i] ?? name;
}

/** Clave para unir variantes del mismo cliente: "Ford-Signature" = "FORDSIGNATURE" = "Ford Signature 1.1". */
export function ownerKey(owner: string): string {
  return stripAccents(owner)
    .toUpperCase()
    .replace(/[-\s]*(PILOTO|FASE\s*\d+|\d+\.\d+)$/, '')
    .replace(/[^A-Z0-9]/g, '');
}

/** País de la pantalla: código en el nombre (EC, CL, MX, PE…) o en el cliente de Broadsign; sin código = Colombia. */
export function unitCountry(unit: BsUnit): string {
  const parts = unit.name.split('_').slice(0, 4).map((x) => stripAccents(x.trim()).toUpperCase());
  for (const x of parts) if (FOREIGN[x]) return FOREIGN[x];
  // Con código de ciudad colombiana (BOG, MED, PER = Pereira…) es Colombia, aunque el cliente de Broadsign sea de otro país.
  if (parts.slice(0, 3).some((x) => GEO.has(x))) return 'Colombia';
  for (const f of unit.frames)
    for (const a of f.ads) {
      const m = a.customer.toUpperCase().match(/^[A-Z0-9]+_([A-Z]{2,3})_/);
      if (m && FOREIGN[m[1]]) return FOREIGN[m[1]];
    }
  return 'Colombia';
}

/** Medida de referencia de la pantalla según su nombre: ANCHOxALTO, HH, VV, LED sin medida o sin marca. */
export function unitMeasure(unit: BsUnit): { label: string; width?: number; height?: number } {
  const d = explicitSize(unit.name);
  if (d) return { label: `${d.width}x${d.height}`, ...d };
  const o = orientationOf(unit.name);
  if (o === 'HH') return { label: 'HH', width: 1920, height: 1080 };
  if (o === 'VV') return { label: 'VV', width: 1080, height: 1920 };
  if (/(^|[^A-Z])LED([^A-Z]|$)/i.test(unit.name)) return { label: 'LED sin medida' };
  return { label: 'sin marca' };
}

/** Nombres de pantallas internas o de prueba (no son clientes). */
export function isTestOwner(owner: string): boolean {
  return /PRUEBA|TEST|DEMO|SHOWROOM|CAPACITACI|STREAMING|STRESS|RS232|LOADER|LABS?$|BROADSIGN|NOTICIAS|HTML|CAPTURADORA|INPUTS/i.test(stripAccents(owner));
}

export function explicitSize(text: string): { width: number; height: number } | undefined {
  const m = text.match(/(\d{3,5})\s*[xX×]\s*(\d{3,5})/);
  return m ? { width: +m[1], height: +m[2] } : undefined;
}

export function frameKind(frameName: string): FrameKind {
  if (/BANNER/i.test(frameName)) return 'banner';
  if (/P\d+\.\d/i.test(frameName)) return 'half';
  return 'full';
}

/** Nombre estándar del formato dentro del cliente. */
export function formatKey(kind: FrameKind, o: Orientation): string | undefined {
  if (o === '?') return undefined;
  if (kind === 'full') return o;
  if (kind === 'half') return `MEDIA PANTALLA ${o}`;
  return o === 'HH' ? 'BANNER HORIZONTAL' : 'BANNER VERTICAL';
}

const DEFAULTS: Record<string, { width: number; height: number }> = {
  HH: { width: 1920, height: 1080 },
  VV: { width: 1080, height: 1920 },
  'MEDIA PANTALLA HH': { width: 960, height: 1080 },
};

export interface ResolvedFrame {
  format: string;
  width?: number;
  height?: number;
  /** De dónde salió la medida. */
  source: 'cliente' | 'nombre de la pantalla' | 'estándar' | 'sin medida';
}

export function resolveFrame(unit: BsUnit, frame: BsFrame, client: Client | undefined): ResolvedFrame {
  const kind = frameKind(frame.name);
  const o = orientationOf(unit.name);
  const own = explicitSize(unit.name);
  if (own && kind === 'full') {
    const label = `${/LED/i.test(unit.name) ? 'LED ' : ''}${unit.store || unit.name}`.toUpperCase();
    const reg = client?.formats.find((f) => f.width === own.width && f.height === own.height);
    return { format: reg?.name ?? label, ...own, source: 'nombre de la pantalla' };
  }
  const key = formatKey(kind, o);
  if (!key) return { format: kind === 'banner' ? 'BANNER (sin orientación)' : 'SIN ORIENTACIÓN (falta HH/VV)', source: 'sin medida' };
  const reg = client?.formats.find((f) => norm(f.name) === norm(key));
  if (reg) return { format: key, width: reg.width, height: reg.height, source: 'cliente' };
  const def = DEFAULTS[key];
  if (def) return { format: key, ...def, source: 'estándar' };
  return { format: key, source: 'sin medida' };
}

/** Medida u orientación escrita en el nombre del arte. */
export function adMarking(adName: string): { width?: number; height?: number; orientation?: Orientation } {
  const dims = explicitSize(adName);
  if (dims) return dims;
  const o = adName.toUpperCase().match(/(?:^|[^A-Z])(HH|VV)(?:[^A-Z]|$)/);
  return o ? { orientation: o[1] as Orientation } : {};
}

export interface AdProblem {
  severity: 'critical' | 'warning' | 'info';
  unit: BsUnit;
  frame: BsFrame;
  ad: BsAd;
  expected: ResolvedFrame;
  text: string;
}

export function checkAds(unit: BsUnit, frame: BsFrame, res: ResolvedFrame, tol: number): AdProblem[] {
  const out: AdProblem[] = [];
  const o = orientationOf(unit.name);
  for (const ad of frame.ads) {
    const m = adMarking(ad.adName);
    if (m.width && m.height && res.width && res.height) {
      const dw = m.width - res.width;
      const dh = m.height - res.height;
      if (Math.abs(dw) > tol || Math.abs(dh) > tol)
        out.push({ severity: 'critical', unit, frame, ad, expected: res, text: `El arte es de ${m.width}×${m.height} y el frame "${frame.name}" es ${res.format} ${res.width}×${res.height}. Se verá estirado, recortado o con franjas.` });
      else if (dw || dh) out.push({ severity: 'info', unit, frame, ad, expected: res, text: `Arte marcado ${m.width}×${m.height} en frame de ${res.width}×${res.height} (${dw >= 0 ? '+' : ''}${dw} / ${dh >= 0 ? '+' : ''}${dh} px, dentro de ±${tol}).` });
    } else if (m.orientation && o !== '?' && m.orientation !== o) {
      out.push({ severity: 'warning', unit, frame, ad, expected: res, text: `El arte dice ${m.orientation} pero la pantalla es ${o}.` });
    }
  }
  return out;
}

/** El cliente de la app que corresponde a un "Customer Name" de Broadsign (p. ej. "INS_Juan Valdez"). */
export function clientForCustomer(clients: Client[], customer: string): Client | undefined {
  const n = norm(customer);
  return clients.find((c) => n.split(' ').includes(norm(c.code)) || n.includes(norm(c.name)));
}

/** Formatos medidos que se pueden guardar en el cliente. */
export function formatsFromRows(rows: { res: ResolvedFrame }[]): ClientFormat[] {
  const map = new Map<string, ClientFormat>();
  for (const { res } of rows) {
    if (!res.width || !res.height) continue;
    const cur = map.get(res.format);
    if (cur) cur.uses++;
    else map.set(res.format, { name: res.format, width: res.width, height: res.height, uses: 1 });
  }
  return [...map.values()];
}

/** CSV para Excel en español (separador ; y BOM UTF-8). */
export function toExcelCSV(rows: (string | number)[][]): Blob {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return new Blob(['\ufeff' + rows.map((r) => r.map(esc).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
}
