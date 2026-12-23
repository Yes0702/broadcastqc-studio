import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, MapPin } from 'lucide-react';
import type { Client } from '../core/naming';
import { loadSites, NO_CLIENT, rowHasMeasure, sitesFor, sitesWithMeasure, type Site } from '../core/sites';
import { kindLabel, menuPart, takeoverFormatsOf, takeoverMatch } from '../core/takeovers';

type Rows = Awaited<ReturnType<typeof loadSites>>;

/** Las pantallas del loop de Broadsign, cargadas una sola vez para todas las piezas. */
export function useSiteRows(): Rows | null {
  const [rows, setRows] = useState<Rows | null>(null);
  useEffect(() => {
    let alive = true;
    void loadSites().then((r) => alive && setRows(r));
    return () => {
      alive = false;
    };
  }, []);
  return rows;
}


/**
 * Si el arte no trae "3x1"/"5x1"… en el nombre pero su medida es de takeover y el cliente tiene un solo
 * tipo de menú donde cabe, ese tipo ("3x1 HH"): sirve para revisar la cuadrícula del takeover.
 */
export function takeoverHint(client: Client | undefined, rows: Rows | null, width: number, height: number, tol: number): string {
  if (!client || !rows || !takeoverFormatsOf(width, height, tol).length) return '';
  const sites = sitesFor(client, rows);
  if (sitesWithMeasure(sites, width, height, tol).length) return '';
  const m = takeoverMatch(sites, width, height, tol);
  return m && m.kinds.length === 1 ? kindLabel(m.kinds[0]) : '';
}

/**
 * Destino del arte: de qué cliente es y en qué pantallas de Broadsign cabe su medida.
 * Si no se reconoce el cliente (o no tiene pantallas con esa medida), qué clientes sí las tienen.
 */
export function Destinations({ client, width, height, tol, rows }: { client: Client | undefined; width: number; height: number; tol: number; rows: Rows | null }) {
  const [open, setOpen] = useState(false);
  const all: Site[] = useMemo(() => (client && rows ? sitesFor(client, rows) : []), [client, rows]);
  const mine: Site[] = useMemo(() => sitesWithMeasure(all, width, height, tol), [all, width, height, tol]);
  const tk = useMemo(() => (mine.length ? undefined : takeoverMatch(all, width, height, tol)), [all, mine.length, width, height, tol]);
  const others = useMemo(() => {
    if (!rows || mine.length || takeoverFormatsOf(width, height, tol).length) return [];
    const count = new Map<string, number>();
    for (const r of rows) if (rowHasMeasure(r, width, height, tol)) count.set(r[0] === NO_CLIENT ? 'sin cliente (pruebas, showroom, eventos)' : r[0], (count.get(r[0] === NO_CLIENT ? 'sin cliente (pruebas, showroom, eventos)' : r[0]) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1]);
  }, [rows, mine.length, width, height, tol]);
  if (!rows || !width || !height) return null;
  const dims = `${width}×${height}`;
  const byCountry = (list: Site[]) => [...new Set(list.map((s) => s.country))].join(', ');
  return (
    <div className="mt-1.5 rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-1.5 text-[11px]">
      {client ? (
        mine.length ? (
          <>
            <button type="button" className="flex items-center gap-1 text-left text-sky-200 hover:underline" onClick={() => setOpen(!open)} aria-expanded={open}>
              {open ? <ChevronDown className="h-3 w-3 shrink-0" /> : <ChevronRight className="h-3 w-3 shrink-0" />}
              <MapPin className="h-3 w-3 shrink-0 text-accent" />
              <span>
                <b>{client.code}</b>: puede llegar a {mine.length} pantalla(s) de {dims} en Broadsign ({byCountry(mine)})
              </span>
            </button>
            {open && (
              <ul className="mt-1 max-h-48 space-y-0.5 overflow-auto pl-5 text-slate-300">
                {mine.map((s) => (
                  <li key={s.id + s.full} title={s.full}>
                    {s.label}
                    {s.fromArts && <span className="text-sky-300/70"> · medida según sus artes</span>}
                    {s.assumed && <span className="text-amber-300/70"> · medida asumida</span>}
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : tk && tk.sites.length ? (
          <>
            <button type="button" className="flex items-start gap-1 text-left text-sky-200 hover:underline" onClick={() => setOpen(!open)} aria-expanded={open}>
              {open ? <ChevronDown className="mt-0.5 h-3 w-3 shrink-0" /> : <ChevronRight className="mt-0.5 h-3 w-3 shrink-0" />}
              <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-accent" />
              <span>
                No hay pantallas de {dims}, pero <b>puede ser un takeover</b> ({tk.kinds.map(kindLabel).join(', ')}): {client.code} tiene {tk.sites.length} menú(s) donde cabe ({byCountry(tk.sites)}). Valida que sea el takeover y el menú correcto.
              </span>
            </button>
            {open && (
              <ul className="mt-1 max-h-48 space-y-0.5 overflow-auto pl-5 text-slate-300">
                {tk.sites.map((s) => (
                  <li key={s.id + s.full} title={s.full}>
                    {s.label} <span className="text-sky-300/70">· menú {kindLabel(menuPart(s)!)}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : tk ? (
          <p className="text-amber-200">
            <MapPin className="mr-1 inline h-3 w-3" />
            {client.code} no tiene pantallas de {dims}. Esa medida es de <b>takeover</b> ({tk.formats.map((f) => f.name.replace(/^TAKEOVER /, '')).join(' / ')}), pero no se le encontraron menús de ese tipo en Broadsign: valida en qué menú va.
          </p>
        ) : (
          <p className="text-amber-200">
            <MapPin className="mr-1 inline h-3 w-3" />
            {client.code} no tiene pantallas de {dims} en Broadsign.
            {others.length > 0 && ` Esa medida la tienen: ${others.slice(0, 6).map(([c, n]) => `${c} (${n})`).join(', ')}${others.length > 6 ? ` y ${others.length - 6} más` : ''}.`}
          </p>
        )
      ) : (
        <p className="text-amber-200">
          <MapPin className="mr-1 inline h-3 w-3" />
          No se reconoce el cliente en el nombre.{' '}
          {takeoverFormatsOf(width, height, tol).length > 0 && `Esa medida es de takeover (${takeoverFormatsOf(width, height, tol).map((f) => f.name.replace(/^TAKEOVER /, '')).join(' / ')}). `}
          {others.length ? `Pantallas de ${dims}: ${others.slice(0, 6).map(([c, n]) => `${c} (${n})`).join(', ')}${others.length > 6 ? ` y ${others.length - 6} clientes más` : ''}.` : `Ninguna pantalla de Broadsign mide ${dims}.`}
        </p>
      )}
    </div>
  );
}
