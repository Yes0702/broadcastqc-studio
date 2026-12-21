/**
 * Sitios (pantallas) de cada cliente según el Loop Snapshot de Broadsign (diciembre 2026).
 * Es un dato fijo que viaja con la app (no se guarda en el navegador) y se carga solo al abrir Clientes.
 */
import type { Client } from './naming';

/** [cliente en Broadsign, nombre de la pantalla, ancho, alto, país] */
type Row = [string, string, number, number, string];

export interface Site {
  /** Nombre completo en Broadsign. */
  full: string;
  /** Nombre corto: ciudad · sitio · pantalla. */
  label: string;
  width: number;
  height: number;
  country: string;
}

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

/** "INS_EC_Tennis_UIO_Quicentro_LED 3x1 (1200x577)" → "EC · UIO · Quicentro · LED 3x1" */
function labelOf(full: string, clientIdx: number, parts: string[]): string {
  const before = parts.slice(1, clientIdx);
  const after = parts.slice(clientIdx + 1);
  const clean = (s: string) =>
    s
      .replace(/\(\s*\d{2,5}\s*[xX×]\s*\d{2,5}[^)]*\)/g, '')
      .replace(/\b\d{2,5}\s*[xX×]\s*\d{2,5}\b/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  const label = [...before, ...after].map(clean).filter(Boolean).join(' · ');
  return label || full;
}

/** Nombres con que algunos clientes aparecen en Broadsign. */
const ALIASES: Record<string, string[]> = {
  FUNDACIONUNIVERSITARIAMARIACANO: ['FUMC'],
};

/** Pantallas del cliente con medida, según Broadsign. */
export function sitesFor(client: Pick<Client, 'code' | 'name'>, rows: Row[]): Site[] {
  const base = [key(client.code), key(client.name)].filter((k) => k.length >= 2);
  const keys = [...new Set([...base, ...base.flatMap((k) => ALIASES[k] ?? [])])];
  // Igual, o el nombre en Broadsign empieza por el del cliente ("Aviatur Pasabordo", "NISSAN-TOUCH").
  const hit = (txt: string) => {
    const t = key(txt);
    return keys.some((k) => t === k || (k.length >= 5 && t.startsWith(k)));
  };
  const out: Site[] = [];
  for (const [cli, full, width, height, country] of rows) {
    const parts = full.split('_').filter((p) => p.trim());
    let idx = parts.findIndex(hit);
    if (idx < 0 && !hit(cli)) continue;
    if (idx < 0) idx = parts.findIndex((p) => key(p) === key(cli));
    out.push({ full, label: idx > 0 ? labelOf(full, idx, parts) : full, width, height, country });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

/** Sitios con esa medida (dentro de la tolerancia). */
export function sitesWithMeasure(sites: Site[], w: number, h: number, tol: number): Site[] {
  return sites.filter((s) => Math.abs(s.width - w) <= tol && Math.abs(s.height - h) <= tol);
}
