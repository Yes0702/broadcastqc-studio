import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Building2, ChevronDown, ChevronRight, Download, MapPin, Monitor, Plus, Ruler, Trash2, Upload } from 'lucide-react';
import type { Client, ClientFormat } from '../core/naming';
import { aspectLabel, downloadBlob } from '../core/format';
import { cleanCode, cleanText, isMallClient, isMeasureOnly, measureLabel, norm } from '../core/naming';
import { newClient, findClient } from '../core/clients';
import { deleteClient, setClients, setTolerance, toast, upsertClient, useStore } from '../store';
import { Card, Field, Toggle } from './ui';
import { ImportScreens } from './ImportScreens';
import { loadSites, sitesFor, sitesWithMeasure, type Site } from '../core/sites';

/** Todos los campos de cada local, como vienen del Loop Snapshot. */
function SitesTable({ sites }: { sites: Site[] }) {
  return (
    <div className="max-h-80 overflow-auto rounded-lg border border-white/[0.05]">
      <table className="w-full text-left text-[11px]">
        <thead className="sticky top-0 bg-ink-900/95 text-[9px] uppercase tracking-wider text-slate-500">
          <tr>
            <th className="px-2 py-1">País</th>
            <th className="px-2 py-1">Ciudad</th>
            <th className="px-2 py-1">Local / sitio</th>
            <th className="px-2 py-1">Medida</th>
            <th className="hidden px-2 py-1 md:table-cell">Frames</th>
            <th className="hidden px-2 py-1 lg:table-cell">Display en Broadsign</th>
            <th className="hidden px-2 py-1 md:table-cell">ID</th>
          </tr>
        </thead>
        <tbody>
          {sites.map((x) => (
            <tr key={x.id + x.full} className="border-t border-white/[0.04] align-top text-slate-300">
              <td className="px-2 py-1 font-mono text-slate-400">{x.country}</td>
              <td className="px-2 py-1 font-mono text-slate-400">{x.city || '—'}</td>
              <td className="px-2 py-1" title={x.full}>
                {x.site}
                <span className="block font-mono text-[9px] text-slate-500 lg:hidden">{x.full}</span>
              </td>
              <td className="whitespace-nowrap px-2 py-1 font-mono">
                {x.width}×{x.height}
                {x.alts.length > 0 && <span className="block font-sans text-[9px] text-sky-300/80" title="El nombre del display trae más de una medida (física y de contenido): el arte puede venir en cualquiera">también {x.alts.map((a) => `${a.width}×${a.height}`).join(', ')}</span>}
                {x.assumed && <span className="block font-sans text-[9px] text-amber-300/80" title="Sin medida en el nombre ni en sus artes: se toma como HH">{x.height > x.width ? 'VV' : 'HH'} asumido</span>}
                {x.fromArts && <span className="block font-sans text-[9px] text-sky-300/80" title="El nombre del display no trae la medida: se tomó de los artes que tiene programados">según sus artes</span>}
              </td>
              <td className="hidden px-2 py-1 text-slate-400 md:table-cell">{x.frames || '—'}</td>
              <td className="hidden break-all px-2 py-1 font-mono text-[10px] text-slate-500 lg:table-cell">{x.full}</td>
              <td className="hidden px-2 py-1 font-mono text-[10px] text-slate-500 md:table-cell">{x.id}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FormatsEditor({ client, onChange }: { client: Client; onChange: (f: ClientFormat[]) => void }) {
  const tol = useStore((s) => s.tolerancePx);
  /** Pantallas del cliente según el Loop Snapshot de Broadsign. */
  const [sites, setSites] = useState<Site[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setOpen(null);
    void loadSites().then((rows) => alive && setSites(sitesFor(client, rows)));
    return () => {
      alive = false;
    };
  }, [client.code, client.name]);
  const [name, setName] = useState('');
  const [w, setW] = useState('');
  const [h, setH] = useState('');
  const add = () => {
    if (!+w || !+h) return toast('Escribe el ancho y el alto.', 'warn');
    // El nombre es opcional: sin nombre queda solo la medida (HH, VV o 1000x800).
    const n = cleanText(name) || measureLabel(Math.round(+w), Math.round(+h), client.useHHVV);
    if (isMeasureOnly({ name: n }) && client.formats.some((f) => isMeasureOnly(f) && f.width === Math.round(+w) && f.height === Math.round(+h))) return toast('Esa medida ya está registrada.', 'warn');
    if (client.formats.some((f) => f.name === n)) return toast(`${n} ya existe.`, 'warn');
    onChange([...client.formats, { name: n, width: Math.round(+w), height: Math.round(+h), uses: 0 }]);
    setName('');
    setW('');
    setH('');
  };
  const sorted = [...client.formats].sort((a, b) => a.name.localeCompare(b.name));
  const orphans = sites.filter((x) => !client.formats.some((f) => sitesWithMeasure([x], f.width, f.height, tol).length));
  const assumedAll = sites.filter((x) => x.assumed).length;
  const fromArtsAll = sites.filter((x) => x.fromArts).length;
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[1fr_80px_80px_auto] gap-2">
        <input className="input !py-1.5 uppercase" placeholder="Referencia o pantalla (opcional)" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <input className="input !py-1.5 font-mono" type="number" placeholder="Ancho" value={w} onChange={(e) => setW(e.target.value)} />
        <input className="input !py-1.5 font-mono" type="number" placeholder="Alto" value={h} onChange={(e) => setH(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button type="button" className="btn-primary !py-1.5" onClick={add} title="Agregar">
          <Plus className="h-4 w-4" />
        </button>
      </div>
      <div className="flex gap-1.5">
        <button
          type="button"
          className="chip hover:border-accent/50"
          onClick={() => {
            setW('1920');
            setH('1080');
          }}
        >
          HH 1920×1080
        </button>
        <button
          type="button"
          className="chip hover:border-accent/50"
          onClick={() => {
            setW('1080');
            setH('1920');
          }}
        >
          VV 1080×1920
        </button>
      </div>
      {sorted.length ? (
        <div className="overflow-hidden rounded-xl border border-white/[0.06]">
          <table className="w-full text-left text-[12px]">
            <thead className="bg-white/[0.03] text-[10px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-3 py-1.5">Referencia</th>
                <th className="px-3 py-1.5">Medida</th>
                <th className="hidden px-3 py-1.5 sm:table-cell">Aspecto</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {sorted.map((f) => {
                const here = sitesWithMeasure(sites, f.width, f.height, tol);
                const isOpen = open === f.name;
                const assumedHere = here.filter((x) => x.assumed).length;
                const fromArtsHere = here.filter((x) => x.fromArts).length;
                return (
                <Fragment key={f.name}>
                <tr className="border-t border-white/[0.04]">
                  <td className="px-3 py-1.5 text-slate-100">
                    {f.name}
                    {here.length > 0 && (
                      <button type="button" className="mt-0.5 flex items-center gap-1 text-left text-[10px] text-accent hover:underline" onClick={() => setOpen(isOpen ? null : f.name)} aria-expanded={isOpen}>
                        {isOpen ? <ChevronDown className="h-3 w-3 shrink-0" /> : <ChevronRight className="h-3 w-3 shrink-0" />}
                        {here.length === 1 ? here[0].label : `${here.length} pantallas con esta medida`}
                        {fromArtsHere > 0 && <span className="text-sky-300/80"> · {fromArtsHere} medida(s) según sus artes</span>}
                        {assumedHere > 0 && <span className="text-amber-300/80"> · {assumedHere} sin medida (asumida)</span>}
                      </button>
                    )}
                  </td>
                  <td className="px-3 py-1.5 font-mono text-slate-300">
                    {f.width}×{f.height}
                  </td>
                  <td className="hidden px-3 py-1.5 font-mono text-slate-400 sm:table-cell">{aspectLabel(f.width, f.height)}</td>
                  <td className="px-2 text-right">
                    <button type="button" className="p-1 text-slate-500 hover:text-red-300" onClick={() => onChange(client.formats.filter((x) => x.name !== f.name))} title="Quitar">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
                {isOpen && (
                  <tr className="bg-white/[0.02]">
                    <td colSpan={4} className="px-2 pb-2 pt-1">
                      <SitesTable sites={here} />
                    </td>
                  </tr>
                )}
                </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      {orphans.length > 0 && (
        <div className="rounded-xl border border-amber-400/20 bg-amber-400/[0.04] p-2">
          <button type="button" className="flex items-center gap-1 text-[11px] text-amber-200 hover:underline" onClick={() => setOpen(open === '__orphans' ? null : '__orphans')} aria-expanded={open === '__orphans'}>
            {open === '__orphans' ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            {orphans.length} pantalla(s) en Broadsign con medidas que el cliente no tiene registradas
          </button>
          {open === '__orphans' && (
            <div className="mt-1.5">
              <SitesTable sites={orphans} />
            </div>
          )}
        </div>
      )}
      {sites.length > 0 && (
        <p className="text-[10px] text-slate-500">
          <MapPin className="mr-1 inline h-3 w-3 text-accent" />
          {sites.length} pantalla(s) de {client.code} en Broadsign (Loop Snapshot del 22 de diciembre de 2026). Despliega cada medida para ver todos sus locales.
          {fromArtsAll > 0 && ` ${fromArtsAll} sin medida en el nombre: se tomó la de sus artes programados.`}
          {assumedAll > 0 && ` ${assumedAll} sin medida en el nombre ni en sus artes: se toman como HH (1920×1080).`}
        </p>
      )}
      {sorted.length ? null : (
        <p className="text-[11px] text-slate-500">Sin medidas todavía. Agrégalas aquí o se irán aprendiendo con las entregas.</p>
      )}
    </div>
  );
}

export function ClientsView() {
  const clients = useStore((s) => s.clients);
  const tol = useStore((s) => s.tolerancePx);
  const [selId, setSelId] = useState<string | undefined>(clients[0]?.id);
  const [newCode, setNewCode] = useState('');
  const [q, setQ] = useState('');
  const [country, setCountry] = useState('');
  const countries = useMemo(() => [...new Set(clients.flatMap((c) => c.countries ?? []))].sort((a, b) => (a === 'Colombia' ? -1 : b === 'Colombia' ? 1 : a.localeCompare(b))), [clients]);
  const shown = useMemo(() => {
    const nq = norm(q);
    return [...clients]
      .filter((c) => (!country || c.countries?.includes(country)) && (!nq || norm(`${c.code} ${c.name}`).includes(nq)))
      .sort((a, b) => a.code.localeCompare(b.code));
  }, [clients, q, country]);
  const fileInput = useRef<HTMLInputElement>(null);
  const sel = clients.find((c) => c.id === selId) ?? clients[0];
  const save = (patch: Partial<Client>) => sel && upsertClient({ ...sel, ...patch, updatedAt: new Date().toISOString() });

  return (
    <div className="space-y-4">
      <ImportScreens onImported={(id) => setSelId(id)} />
      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card title={`Clientes (${shown.length})`} icon={<Building2 className="h-4 w-4 text-accent" />}>
            <div className="mb-3 flex gap-2">
              <input className="input !py-1.5 font-mono uppercase" placeholder="Código nuevo (KFC)" value={newCode} onChange={(e) => setNewCode(e.target.value)} />
              <button
                type="button"
                className="btn-primary !py-1.5"
                onClick={() => {
                  const code = cleanCode(newCode).trim();
                  if (!code) return;
                  if (findClient(clients, code)) return toast(`${code} ya existe.`, 'warn');
                  const c = newClient(code);
                  upsertClient(c);
                  setSelId(c.id);
                  setNewCode('');
                }}
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            <div className="mb-2 flex gap-2">
              <input className="input !py-1.5" placeholder="Buscar…" value={q} onChange={(e) => setQ(e.target.value)} />
              {countries.length > 0 && (
                <select className="input !w-auto !py-1.5" value={country} onChange={(e) => setCountry(e.target.value)} aria-label="País">
                  <option value="">Todos los países</option>
                  {countries.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="max-h-[60vh] space-y-1.5 overflow-y-auto pr-1">
              {shown.map((c) => (
                  <button
                    type="button"
                    key={c.id}
                    onClick={() => setSelId(c.id)}
                    className={`w-full rounded-lg border px-3 py-2 text-left transition ${c.id === sel?.id ? 'border-accent/50 bg-accent/10' : 'border-white/[0.06] hover:border-white/15'}`}
                  >
                    <p className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                      {c.code}
                      {c.requiredFps && <span className="chip !text-[9px] text-amber-300">{c.requiredFps} fps{c.fpsOnlyTakeover ? ' takeover' : ''}</span>}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      {c.name !== c.code ? `${c.name} · ` : ''}
                      {c.formats.length} medida(s)
                      {c.countries?.length ? ` · ${c.countries.join(', ')}` : ''}
                    </p>
                  </button>
                ))}
              {!shown.length && <p className="text-[11px] text-slate-500">Ningún cliente coincide.</p>}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="btn-ghost text-xs"
                onClick={() =>
                  downloadBlob(
                    new Blob([JSON.stringify(clients, null, 2)], {
                      type: 'application/json',
                    }),
                    `clientes_broadcastqc_${new Date().toISOString().slice(0, 10)}.json`,
                  )
                }
              >
                <Download className="h-3.5 w-3.5" /> Exportar
              </button>
              <button type="button" className="btn-ghost text-xs" onClick={() => fileInput.current?.click()}>
                <Upload className="h-3.5 w-3.5" /> Importar
              </button>
              <input
                ref={fileInput}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  try {
                    const data = JSON.parse(await f.text()) as Client[];
                    if (!Array.isArray(data) || !data.every((c) => c.code)) throw new Error('formato inválido');
                    // Fusión: mismas pantallas por nombre, se suman las nuevas.
                    const merged = [...clients];
                    for (const inc of data) {
                      const i = merged.findIndex((c) => c.code.toUpperCase() === inc.code.toUpperCase());
                      if (i < 0)
                        merged.push({
                          ...newClient(inc.code, inc.name),
                          ...inc,
                        });
                      else {
                        const cur = merged[i];
                        const formats = [...cur.formats];
                        for (const fmt of inc.formats ?? []) if (!formats.some((x) => x.name === fmt.name)) formats.push(fmt);
                        merged[i] = {
                          ...cur,
                          ...inc,
                          id: cur.id,
                          formats,
                          campaigns: [...new Set([...(cur.campaigns ?? []), ...(inc.campaigns ?? [])])],
                        };
                      }
                    }
                    setClients(merged);
                    toast(`${data.length} cliente(s) importado(s) y fusionado(s).`, 'ok');
                  } catch (err) {
                    toast(`No se pudo importar: ${err instanceof Error ? err.message : String(err)}`, 'error');
                  }
                }}
              />
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
              Los clientes se guardan en este navegador. Exporta el archivo y compártelo para que ejecutivos y programadores usen las mismas medidas.
            </p>
          </Card>

          <Card title="Tolerancia de medidas" icon={<Ruler className="h-4 w-4 text-accent" />}>
            <Field label={`±${tol} px entre la medida marcada y la real`} hint="Los artes suelen llegar 1–2 px distintos a lo marcado. Más allá de esta tolerancia queda para validar.">
              <input type="range" min={0} max={20} value={tol} onChange={(e) => setTolerance(+e.target.value)} className="w-full" />
            </Field>
          </Card>
        </div>

        {sel ? (
          <div className="min-w-0 space-y-4">
            <Card
              title={`Reglas de ${sel.code}`}
              icon={<Building2 className="h-4 w-4 text-accent" />}
              actions={
                <button
                  type="button"
                  className="btn-danger !px-2.5 !py-1 text-[11px]"
                  onClick={() => {
                    if (!window.confirm(`¿Eliminar el cliente ${sel.code} y todo lo aprendido?`)) return;
                    deleteClient(sel.id);
                    setSelId(undefined);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Eliminar
                </button>
              }
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Código en el nombre del archivo">
                  <input className="input font-mono uppercase" value={sel.code} onChange={(e) => save({ code: cleanCode(e.target.value) })} />
                </Field>
                <Field label="Nombre comercial">
                  <input className="input" value={sel.name} onChange={(e) => save({ name: e.target.value })} />
                </Field>
                <Field label="Cuadros por segundo obligatorios (videos)" hint="Ej.: KFC a 15 fps porque más cuadros afectan el rendimiento del player.">
                  <select
                    className="input"
                    value={sel.requiredFps ?? ''}
                    onChange={(e) =>
                      save({
                        requiredFps: e.target.value ? +e.target.value : undefined,
                      })
                    }
                  >
                    <option value="">Sin exigencia</option>
                    {[15, 24, 25, 29.97, 30].map((f) => (
                      <option key={f} value={f}>
                        {f} fps
                      </option>
                    ))}
                  </select>
                  {sel.requiredFps && (
                    <div className="mt-2">
                      <Toggle checked={!!sel.fpsOnlyTakeover} onChange={(v) => save({ fpsOnlyTakeover: v })} label="Solo en takeovers (TAKEOVER o 2X1 … 8X1 en el nombre)" />
                    </div>
                  )}
                </Field>
                <Field label="Duraciones permitidas (s)" hint="Separadas por coma. Vacío = cualquiera.">
                  <input
                    className="input font-mono"
                    key={sel.id}
                    defaultValue={sel.durations.join(', ')}
                    onBlur={(e) =>
                      save({
                        durations: e.target.value
                          .split(/[,;\s]+/)
                          .map(Number)
                          .filter((x) => x > 0),
                      })
                    }
                  />
                </Field>
              </div>
              <div className="mt-2">
                <Toggle checked={sel.useHHVV} onChange={(v) => save({ useHHVV: v })} label="Marcar 1920×1080 como (HH) y 1080×1920 como (VV)" />
              </div>
              <div className="mt-2">
                <Toggle checked={isMallClient(sel)} onChange={(v) => save({ isMall: v })} label="Centro comercial: no alertar por marcas de tiendas en sus artes (solo por medidas)" />
              </div>
              <Field label="Notas para el equipo">
                <textarea className="input min-h-[70px]" key={`n-${sel.id}`} defaultValue={sel.notes} onBlur={(e) => save({ notes: e.target.value })} />
              </Field>
            </Card>

            <Card title={`Medidas de ${sel.code} (${sel.formats.length})`} icon={<Monitor className="h-4 w-4 text-accent" />}>
              <FormatsEditor client={sel} onChange={(formats) => save({ formats })} />
            </Card>

          </div>
        ) : (
          <Card>
            <p className="text-sm text-slate-400">Crea un cliente para empezar.</p>
          </Card>
        )}
      </div>
    </div>
  );
}
