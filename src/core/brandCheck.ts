/**
 * Alerta de marca: lee el texto del arte (OCR en el navegador, sin subir nada) y avisa si
 * aparece el nombre de OTRO cliente de la red. Es solo una alerta: no impide descargar.
 * Los logos que son puro dibujo (sin letras legibles) no se pueden leer.
 */
import { sameBrand } from './countries';
import { isMallClient, type Client } from './naming';
import type { QCIssue } from '../types';
import { extractFrame } from './convert';

type OcrWorker = { setParameters: (p: Record<string, string>) => Promise<unknown>; recognize: (img: Blob | HTMLCanvasElement) => Promise<{ data: { text: string } }> };
let workerP: Promise<OcrWorker> | null = null;

function getWorker(): Promise<OcrWorker> {
  if (!workerP) {
    workerP = (async () => {
      const { createWorker } = await import('tesseract.js');
      const base = new URL('./ocr/', document.baseURI).href;
      const w = (await createWorker('spa', 1, {
        workerPath: base + 'worker.min.js',
        corePath: base,
        langPath: base,
        gzip: true,
        workerBlobURL: false,
      })) as unknown as OcrWorker;
      // Texto disperso: los anuncios tienen palabras sueltas de tamaños muy distintos.
      await w.setParameters({ tessedit_pageseg_mode: '11' });
      return w;
    })();
    workerP.catch(() => (workerP = null));
  }
  return workerP;
}

/**
 * Versiones de la imagen para el OCR: una grande (lado largo 1000–2000 px) para la letra pequeña
 * y una reducida (640 px) para los titulares y logos con letras enormes, que a tamaño real no se leen.
 */
async function prepare(blob: Blob): Promise<HTMLCanvasElement[]> {
  const bmp = await createImageBitmap(blob);
  const long = Math.max(bmp.width, bmp.height) || 1;
  const sizes = [Math.min(2000, Math.max(1000, long))];
  if (long > 800) sizes.push(640);
  const out = sizes.map((target) => scaled(bmp, target / long));
  bmp.close();
  return out;
}

function scaled(bmp: ImageBitmap, k: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

/** Texto legible del arte. En videos se leen dos cuadros (30 % y 70 % de la duración). */
/** `frames` recibe los cuadros leídos (sirven también para revisar la cuadrícula de los takeovers). */
export async function readArtText(file: File, kind: 'image' | 'video', durationSec?: number, frames?: Blob[], given?: Blob[]): Promise<string> {
  const w = await getWorker();
  const imgs: Blob[] = [];
  if (kind === 'image') imgs.push(file);
  else if (given?.length) imgs.push(...given);
  else {
    const d = durationSec && durationSec > 0 ? durationSec : 2;
    for (const t of [0.3, 0.7]) imgs.push(await extractFrame(file, Math.max(0, d * t)));
  }
  frames?.push(...imgs);
  const out: string[] = [];
  for (const b of imgs) for (const c of await prepare(b)) out.push((await w.recognize(c)).data.text);
  return out.join('\n');
}

// ---------- Comparación con los clientes ----------

const flat = (s: string) =>
  ` ${s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/&/g, ' Y ')
    .replace(/[^A-Z0-9Ñ]+/g, ' ')
    .trim()} `;

/** Palabras que no identifican una marca por sí solas. */
const GENERIC = new Set(
  'CC LA LAS EL LOS DE DEL Y U DR DRA BANCO SEGUROS TIENDAS TIENDA DROGUERIAS DROGUERIA CLINICA COLEGIO FUNDACION INSTFUNDACION INST UNIVERSITARIA UNIVERSIDAD GRUPO GROUP CORP CORPORACION CAFE CAFETERIA RESTAURANTE PLAZA CENTRO COMERCIAL MALL EXPRESS CALLE SAS SA COLOMBIA ECUADOR PERU MEXICO'.split(' '),
);
/** Nombres de cliente que también son palabras comunes en un anuncio: solo cuentan con su nombre completo de varias palabras. */
const COMMON = new Set(
  'SEMANA CORONA TESORO EXITO GREAT COLLECTION CRYSTAL DOLCE LIMONADA UNIVERSAL ECONOMICAS MASCOTAS FAJAS AMBIENTE PROVIDENCIA SAVORY MERCI JUMBO TRIBAL RIFLE ITALO ICONA REFRESCATE COUNTRY OFERTA TABERNA PALMERAS MILITAR ALIADAS CORRAL ESPANOL NACIONAL CENTRAL PREMIUM FRESH TEAM EASY ALFA FORO POKE RAMO SPEC PASH KOBE TUGO STAV CUN AVA GREKO POLITO ESENTTIA NORTE OCCIDENTE ORO TOTEM REFORMA ARMONIA MODA SALUD MEDICA COFFEE SNACKS DRINKS TRAVEL MEDIA RETAIL GOURMET BEAUTY'.split(' '),
);
/** Siglas de 3–4 letras que sí identifican una marca. */
const SHORT_BRANDS = new Set('KFC BBVA OXXO IQOS LEGO TIGO BOSI FORD JAC BVC'.split(' '));

/** Frases que identifican a un cliente en un texto. */
function phrasesOf(c: Pick<Client, 'code' | 'name'>, strict: boolean): string[] {
  const out = new Set<string>();
  for (const raw of [c.code, c.name]) {
    const full = flat(raw).trim();
    if (!full) continue;
    const brand = full
      .split(' ')
      .filter((w) => !GENERIC.has(w))
      .join(' ');
    for (const p of [full, brand]) {
      if (!p) continue;
      const words = p.split(' ');
      if (words.length >= 2 && p.replace(/ /g, '').length >= 6) out.add(p);
      else if (words.length === 1) {
        if (SHORT_BRANDS.has(p)) out.add(p);
        else if (p.length >= 5 && (!strict || !COMMON.has(p))) out.add(p);
      }
    }
  }
  return [...out];
}

function found(text: string, compact: string, phrase: string): boolean {
  if (text.includes(` ${phrase} `)) return true;
  // Logos con letras pegadas: "JUANVALDEZ".
  const p = phrase.replace(/ /g, '');
  return phrase.includes(' ') && p.length >= 8 && compact.includes(p);
}

/** Palabras distintivas de un cliente (para no alertar por marcas hermanas: FALABELLA / BANCO FALABELLA). */
const distinct = (c: Pick<Client, 'code' | 'name'>) =>
  new Set(
    flat(`${c.code} ${c.name}`)
      .trim()
      .split(' ')
      .filter((w) => w.length >= 5 && !GENERIC.has(w)),
  );

export interface BrandResult {
  /** Se lee la marca del cliente elegido. */
  own?: string;
  /** Otros clientes cuyo nombre aparece en el arte. */
  others: { client: Client; phrase: string }[];
}

export function brandCheck(ocrText: string, selected: Client | undefined, clients: Client[]): BrandResult {
  const text = flat(ocrText);
  const compact = text.replace(/ /g, '');
  const res: BrandResult = { others: [] };
  if (selected) res.own = phrasesOf(selected, false).find((p) => found(text, compact, p));
  const mine = selected ? distinct(selected) : new Set<string>();
  const seen = new Set<string>();
  for (const c of clients) {
    if (selected && (c.id === selected.id || sameBrand(c.code, selected.code))) continue;
    if ([...distinct(c)].some((w) => mine.has(w))) continue;
    const hit = phrasesOf(c, true).find((p) => found(text, compact, p));
    if (!hit) continue;
    // Si una frase ya cubre a otra ("GRAN POLLO" y "EL GRAN POLLO"), se muestra una vez.
    const k = hit.replace(/ /g, '');
    if ([...seen].some((s) => s.includes(k) || k.includes(s))) continue;
    seen.add(k);
    res.others.push({ client: c, phrase: hit });
  }
  return res;
}

export function brandIssues(id: string, ocrText: string | undefined, selected: Client | undefined, clients: Client[]): QCIssue[] {
  // Sin saber de qué cliente es la entrega no hay con qué comparar.
  if (!ocrText || !selected) return [];
  const { others } = brandCheck(ocrText, selected, clients);
  if (!others.length) return [];
  const list = others
    .slice(0, 4)
    .map((o) => `«${o.phrase}» (${o.client.code})`)
    .join(', ');
  return [
    {
      id: `brand-${id}`,
      severity: 'warning',
      category: 'contenido',
      title: '¿Arte de otro cliente?',
      detail: `En el arte se lee ${list}${selected ? `, y la entrega es de ${selected.code}` : ''}. Revisa que no sea un arte equivocado antes de programarlo. Si es un aliado o un medio de pago, ignora esta alerta: no impide descargar.`,
    },
  ];
}

// ---------- Revisión de la entrega completa ----------

export interface Suspect {
  client: Client;
  /** Textos leídos en los artes que nombran a ese cliente. */
  read: string[];
  /** Medidas de las piezas que solo tiene registradas ese cliente (no el elegido). */
  measures: string[];
}

/**
 * Otros clientes a los que apunta la entrega, mirando TODAS las piezas juntas: el texto leído en
 * cualquier arte y las medidas que no son del cliente elegido pero sí de otro. Así, si un arte
 * delata al cliente real, la alerta sale en todas las piezas de la entrega.
 */
export function deliverySuspects(
  pieces: { ocr?: string; width?: number; height?: number }[],
  selected: Client | undefined,
  clients: Client[],
  tolerance: number,
): Suspect[] {
  if (!selected) return [];
  const map = new Map<string, Suspect>();
  const get = (c: Client) => {
    let s = map.get(c.id);
    if (!s) map.set(c.id, (s = { client: c, read: [], measures: [] }));
    return s;
  };
  const mall = isMallClient(selected);
  const near = (w: number, h: number, fw: number, fh: number) => Math.abs(w - fw) <= tolerance && Math.abs(h - fh) <= tolerance;
  for (const p of pieces) {
    // En un centro comercial los artes anuncian sus tiendas: solo cuentan las medidas.
    if (p.ocr && !mall) for (const o of brandCheck(p.ocr, selected, clients).others) if (!get(o.client).read.includes(o.phrase)) get(o.client).read.push(o.phrase);
    const w = p.width ?? 0;
    const h = p.height ?? 0;
    if (!w || !h || !selected.formats.length) continue;
    if (near(w, h, 1920, 1080) || near(w, h, 1080, 1920)) continue;
    if (selected.formats.some((f) => near(w, h, f.width, f.height))) continue;
    const owners = clients.filter((c) => c.id !== selected.id && !sameBrand(c.code, selected.code) && c.formats.some((f) => near(w, h, f.width, f.height)));
    // Una medida que tienen muchos clientes no dice de quién es.
    if (owners.length === 0 || owners.length > 3) continue;
    for (const c of owners) if (!get(c).measures.includes(`${w}×${h}`)) get(c).measures.push(`${w}×${h}`);
  }
  // Primero el que más pruebas tiene (texto leído pesa más que una medida).
  return [...map.values()]
    .map((s) => ({ s, score: s.read.length * 2 + s.measures.length }))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.s);
}

export function suspectText(s: Suspect): string {
  const why = [s.read.length ? `en el arte se lee ${s.read.map((r) => `«${r}»`).join(', ')}` : '', s.measures.length ? `${s.measures.length > 1 ? 'las medidas' : 'la medida'} ${s.measures.join(', ')} ${s.measures.length > 1 ? 'son' : 'es'} de ese cliente` : '']
    .filter(Boolean)
    .join(' y ');
  return `${s.client.code} (${why})`;
}

/** Alerta de la entrega, la misma en cada pieza. Solo avisa: no impide descargar. */
export function deliveryBrandIssues(id: string, suspects: Suspect[], selected: Client | undefined): QCIssue[] {
  if (!suspects.length || !selected) return [];
  return [
    {
      id: `brand-${id}`,
      severity: 'warning',
      category: 'contenido',
      title: '¿Arte de otro cliente?',
      detail: `La entrega está como ${selected.code}, pero apunta a ${suspects.slice(0, 3).map(suspectText).join('; ')}. Revisa el cliente antes de programar. Si es un aliado o un medio de pago, ignora esta alerta: no impide descargar.`,
    },
  ];
}
