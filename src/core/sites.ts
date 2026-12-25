/**
 * Pantallas (locales) de cada cliente según el Loop Snapshot de Broadsign (diciembre 2026).
 * Es un dato fijo que viaja con la app (no se guarda en el navegador) y se carga solo al abrir Clientes.
 * Si el nombre del display no trae la medida, se toma la de los artes programados; si tampoco, HH (1920x1080) asumido.
 */
import type { Client } from './naming';
import { COUNTRY_NAMES, splitCode } from './countries';

/**
 * [cliente, nombre en Broadsign, ancho, alto, país, ciudad, ID del display, origen de la medida (0 nombre, 1 asumida, 2 artes), local, frames,
 *  otras medidas del nombre ("1536x384|…": p. ej. la del contenido en "LED 2816x192 (1536x384)")]
 * Cliente "SIN CLIENTE": pruebas, showroom y eventos sin cliente; están para que ningún display quede por fuera.
 */
type Row = [string, string, number, number, string, string, string, number, string, string, string?];

export const NO_CLIENT = 'SIN CLIENTE';

export interface Site {
  /** Nombre completo del display en Broadsign. */
  full: string;
  /** Local o sitio (lo que sigue al cliente en el nombre). */
  site: string;
  /** Nombre corto: país · ciudad · local. */
  label: string;
  width: number;
  height: number;
  country: string;
  city: string;
  /** ID del display unit en Broadsign. */
  id: string;
  /** Sin medida en Broadsign ni en sus artes: se toma como HH. */
  assumed: boolean;
  /** Sin medida en el nombre del display: se tomó de los artes que tiene programados. */
  fromArts: boolean;
  frames: string;
  /** Otras medidas que trae el nombre (física y de contenido): el arte puede venir en cualquiera. */
  alts: { width: number; height: number }[];
}

const parseAlts = (s: string | undefined) =>
  (s ?? '')
    .split('|')
    .filter(Boolean)
    .map((d) => {
      const [width, height] = d.split('x').map(Number);
      return { width, height };
    });

let cache: Promise<Row[]> | null = null;
export function loadSites(): Promise<Row[]> {
  cache ??= import('./networkSites.json').then((m) => (m.default ?? m) as unknown as Row[]);
  return cache;
}

const key = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

/** Nombres con que algunos clientes aparecen en Broadsign. */
const ALIASES: Record<string, string[]> = {
  FUNDACIONUNIVERSITARIAMARIACANO: ['FUMC'],
};

/** Pantallas del cliente según Broadsign (cada display ya viene asignado a su cliente). */
export function sitesFor(client: Pick<Client, 'code' | 'name'>, rows: Row[]): Site[] {
  // Cliente dividido por país (KFC, KFC EC, KFC CL): las pantallas de la marca, solo de su país.
  const split = splitCode(client.code);
  const onlyCountry = split.country;
  const nameBase = onlyCountry ? client.name.replace(new RegExp(`\\s+${COUNTRY_NAMES[onlyCountry] ?? onlyCountry}$`, 'i'), '') : client.name;
  const base = (onlyCountry ? [key(split.base), key(nameBase)] : [key(client.code), key(client.name)]).filter((k) => k.length >= 2);
  const keys = [...new Set([...base, ...base.flatMap((k) => ALIASES[k] ?? [])])];
  // Igual, o un nombre empieza por el otro (clientes renombrados: "AVIATUR PASABORDO", "NISSAN TOUCH").
  const hit = (txt: string) => {
    const t = key(txt);
    return keys.some((k) => t === k || (k.length >= 5 && t.startsWith(k)) || (t.length >= 5 && k.startsWith(t)));
  };
  const out: Site[] = [];
  for (const [cli, full, width, height, country, city, id, assumed, site, frames, alts] of rows) {
    if (cli === NO_CLIENT || !hit(cli) || (onlyCountry && country !== onlyCountry)) continue;
    const label = [country, city, site].filter(Boolean).join(' · ');
    out.push({ full, site: site || full, label, width, height, country, city, id, assumed: assumed === 1, fromArts: assumed === 2, frames, alts: parseAlts(alts) });
  }
  // Centros comerciales sin pantallas propias: las del Circuito Enmedio que están en ese centro ("ENM_BOG_CC_TITAN PLAZA_…").
  if (!out.length) {
    const mall = keys.map((k) => k.replace(/^(CC|CENTROCOMERCIAL)/, '')).filter((k) => k.length >= 4);
    for (const [cli, full, width, height, country, city, id, assumed, site, frames, alts] of rows) {
      if (cli !== 'CIRCUITO ENMEDIO' || !full.split('_').some((p) => mall.includes(key(p)))) continue;
      out.push({ full, site, label: [country, city, site].filter(Boolean).join(' · '), width, height, country, city, id, assumed: assumed === 1, fromArts: assumed === 2, frames, alts: parseAlts(alts) });
    }
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

/** Sitios con esa medida (dentro de la tolerancia). */
export function sitesWithMeasure(sites: Site[], w: number, h: number, tol: number): Site[] {
  const near = (a: { width: number; height: number }) => Math.abs(a.width - w) <= tol && Math.abs(a.height - h) <= tol;
  return sites.filter((s) => near(s) || s.alts.some(near));
}

/** ¿La fila del loop tiene esa medida (la principal u otra del nombre)? */
export function rowHasMeasure(r: Row, w: number, h: number, tol: number): boolean {
  const near = (a: number, b: number) => Math.abs(a - w) <= tol && Math.abs(b - h) <= tol;
  return near(r[2], r[3]) || parseAlts(r[10]).some((a) => near(a.width, a.height));
}
