/**
 * Toda la red: agrupa las pantallas del Loop Snapshot por país y por cliente (dueño de la pantalla según su nombre).
 */
import { isTestOwner, ownerKey, unitCountry, unitMeasure, unitOwner, type BsUnit } from './broadsign';

export interface NetClient {
  country: string;
  key: string;
  /** Nombre más usado en Broadsign. */
  name: string;
  /** Otras formas en que aparece escrito. */
  variants: string[];
  units: BsUnit[];
  hh: number;
  vv: number;
  led: number;
  unmarked: number;
  /** Medidas escritas en el nombre (ANCHOxALTO → pantallas). */
  sizes: Map<string, number>;
  test: boolean;
  /** Red propia de Enmedio (ENM_…_TE, CC, GM, SM): los clientes son los anunciantes, no el dueño. */
  network: boolean;
}

function lev1(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const ra = a.slice(i + 1), rb = b.slice(i + 1);
  return ra === rb || a.slice(i) === rb || ra === b.slice(i);
}

export function groupNetwork(units: BsUnit[]): NetClient[] {
  const raw = new Map<string, { country: string; key: string; names: Map<string, number>; units: BsUnit[] }>();
  for (const u of units) {
    const owner = unitOwner(u.name);
    const country = unitCountry(u);
    const key = ownerKey(owner) || owner.toUpperCase();
    const id = `${country}|${key}`;
    const e = raw.get(id) ?? raw.set(id, { country, key, names: new Map(), units: [] }).get(id)!;
    e.units.push(u);
    e.names.set(owner, (e.names.get(owner) ?? 0) + 1);
  }
  // Une variantes: "KFC 045 Plaza Sur" → KFC; "Medicty" → Medicity (una letra de diferencia).
  const list = [...raw.values()].sort((a, b) => b.units.length - a.units.length);
  const merged: typeof list = [];
  for (const e of list) {
    const firstName = [...e.names.keys()][0].toUpperCase();
    const target = merged.find(
      (m) =>
        m.country === e.country &&
        m.units.length >= 3 &&
        ((m.key.length >= 3 && [...m.names.keys()].some((n) => new RegExp(`^${n.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([\\s\\-#]*\\d|\\s)`).test(firstName))) ||
          (m.key.length >= 6 && e.key.length >= 6 && lev1(m.key, e.key))),
    );
    if (target) {
      target.units.push(...e.units);
      e.names.forEach((n, k) => target.names.set(k, (target.names.get(k) ?? 0) + n));
    } else merged.push({ ...e, names: new Map(e.names), units: [...e.units] });
  }
  return merged
    .map((e) => {
      const names = [...e.names.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
      const c: NetClient = { country: e.country, key: e.key, name: names[0], variants: names.slice(1), units: e.units, hh: 0, vv: 0, led: 0, unmarked: 0, sizes: new Map(), test: names.some(isTestOwner) || isTestOwner(e.key), network: e.key.length <= 3 && e.units.filter((u) => /^(ENM|LBS|CC|GM)_/i.test(u.name)).length >= e.units.length * 0.8 };
      for (const u of e.units) {
        const m = unitMeasure(u);
        // 1920x1080 escrito con números cuenta como HH (y 1080x1920 como VV).
        if (m.label === 'HH' || (m.width === 1920 && m.height === 1080)) c.hh++;
        else if (m.label === 'VV' || (m.width === 1080 && m.height === 1920)) c.vv++;
        else if (m.label === 'LED sin medida') c.led++;
        else if (m.label === 'sin marca') c.unmarked++;
        else c.sizes.set(m.label, (c.sizes.get(m.label) ?? 0) + 1);
      }
      return c;
    })
    .sort((a, b) => a.country.localeCompare(b.country) || b.units.length - a.units.length);
}

/** Orden de países: Colombia primero, luego por cantidad de pantallas. */
export function countriesOf(list: NetClient[]): { country: string; units: number; clients: number }[] {
  const m = new Map<string, { country: string; units: number; clients: number }>();
  list.forEach((c) => {
    const e = m.get(c.country) ?? m.set(c.country, { country: c.country, units: 0, clients: 0 }).get(c.country)!;
    e.units += c.units.length;
    if (!c.test && !c.network) e.clients++;
  });
  return [...m.values()].sort((a, b) => (a.country === 'Colombia' ? -1 : b.country === 'Colombia' ? 1 : b.units - a.units));
}

/** "HH, VV, 1000x800" para guardar en el cliente o mostrar. */
export function measureList(c: NetClient): string[] {
  const out: string[] = [];
  if (c.hh) out.push('HH');
  if (c.vv) out.push('VV');
  [...c.sizes.entries()].sort((a, b) => b[1] - a[1]).forEach(([s]) => out.push(s));
  return out;
}
