/**
 * Medidas de arte de los takeovers (el arte que cubre todas las pantallas de un menú 2x1 … 8x1).
 * Sirven para cualquier cliente con menús así en Broadsign, no solo KFC: en Broadsign cada pantalla
 * del menú mide 1920x1080 o 1080x1920, pero el takeover llega en una sola pieza con estas medidas.
 */
import { splitCode } from './countries';
import type { Site } from './sites';
import TAKEOVER_CLIENTS from './takeoverClients.json';

const key = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const SCREENS = new Map(Object.entries(TAKEOVER_CLIENTS.screens as Record<string, string[]>).map(([c, d]) => [key(c), d]));

/**
 * ¿El cliente tiene una pantalla real (videowall, LED…) con esa medida? Entonces un arte de esa medida es para
 * esa pantalla y no un takeover (p. ej. los videowalls 2x1 de Banco Falabella de 3840x1080).
 */
export function isRealScreenMeasure(clientCode: string | undefined, width: number, height: number, tol = 5): boolean {
  if (!clientCode) return false;
  return (SCREENS.get(key(splitCode(clientCode).base)) ?? []).some((d) => {
    const [w, h] = d.split('x').map(Number);
    return Math.abs(w - width) <= tol && Math.abs(h - height) <= tol;
  });
}

export interface TakeoverFormat {
  name: string;
  width: number;
  height: number;
  /** Menús donde va: número de pantallas + orientación ("3HH", "5VV"…). */
  kinds: string[];
}

export const TAKEOVER_FORMATS: TakeoverFormat[] = [
  { name: 'TAKEOVER 2X1 HH · 5X1 HH · 6X1 HH', width: 3840, height: 1080, kinds: ['2HH', '5HH', '6HH'] },
  { name: 'TAKEOVER 3X1 HH · 4X1 HH · 2X1 HH DOBLECARA', width: 3412, height: 1920, kinds: ['3HH', '4HH', '2HH'] },
  { name: 'TAKEOVER 3X1 HH LINEAL', width: 5760, height: 1080, kinds: ['3HH'] },
  { name: 'TAKEOVER 3X1 VV LINEAL', width: 3240, height: 1920, kinds: ['3VV'] },
  { name: 'TAKEOVER 5X1 SPLITTER HH', width: 2880, height: 1080, kinds: ['5HH'] },
  { name: 'TAKEOVER 5X1 VV · 6X1 VV · 7X1 VV', width: 2160, height: 1920, kinds: ['5VV', '6VV', '7VV'] },
  { name: 'TAKEOVER 8X1 VV', width: 4320, height: 3840, kinds: ['8VV'] },
];

/** Tipo de menú según el nombre del display ("…_3x1 HH" → "3HH"); sin orientación cuenta como HH. */
export function menuKind(displayName: string): string | undefined {
  const up = displayName.toUpperCase().replace(/_/g, ' ');
  const m = /(?:^|[^0-9])([2-8])\s*[X*×]\s*1(?![0-9])/.exec(up);
  if (!m) return undefined;
  return `${m[1]}${/\b(VV|VT|VERTICAL)\b/.test(up) && !/\bHH\b/.test(up) ? 'VV' : 'HH'}`;
}

/** Tipo de menú de una pantalla que es parte de un takeover: HH o VV suelta, sin ser videowall ni LED. */
export function menuPart(s: Pick<Site, 'full' | 'width' | 'height'>): string | undefined {
  if (/\bVW\b|VIDEO\s*WALL|\bLED\b/i.test(s.full.replace(/_/g, ' '))) return undefined;
  const hhvv = (Math.abs(s.width - 1920) <= 5 && Math.abs(s.height - 1080) <= 5) || (Math.abs(s.width - 1080) <= 5 && Math.abs(s.height - 1920) <= 5);
  return hhvv ? menuKind(s.full) : undefined;
}

export const kindLabel = (k: string) => `${k[0]}x1 ${k.slice(1)}`;

/** Formatos de takeover con esa medida (dentro de la tolerancia). */
export function takeoverFormatsOf(width: number, height: number, tol: number): TakeoverFormat[] {
  return TAKEOVER_FORMATS.filter((f) => Math.abs(f.width - width) <= tol && Math.abs(f.height - height) <= tol);
}

export interface TakeoverMatch {
  formats: TakeoverFormat[];
  /** Pantallas del cliente en menús donde cabe ese takeover. */
  sites: Site[];
  /** Tipos de menú encontrados ("3HH"…). */
  kinds: string[];
}

/** Si la medida es de takeover, en qué menús del cliente puede ir. */
export function takeoverMatch(sites: Site[], width: number, height: number, tol: number): TakeoverMatch | undefined {
  const formats = takeoverFormatsOf(width, height, tol);
  if (!formats.length) return undefined;
  const ok = new Set(formats.flatMap((f) => f.kinds));
  const hit = sites.filter((s) => {
    const k = menuPart(s);
    return k !== undefined && ok.has(k);
  });
  return { formats, sites: hit, kinds: [...new Set(hit.map((s) => menuPart(s)!))].sort() };
}
