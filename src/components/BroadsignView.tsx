import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Copy, FileSpreadsheet, MonitorSmartphone, Save, Search, Trash2 } from 'lucide-react';
import {
  checkAds,
  clientForCustomer,
  decodeText,
  formatsFromRows,
  orientationOf,
  parseLoopSnapshot,
  resolveFrame,
  toExcelCSV,
  unitCountry,
  unitOwner,
  type AdProblem,
  type BsFrame,
  type BsSnapshot,
  type BsUnit,
  type ResolvedFrame,
} from '../core/broadsign';
import type { Client } from '../core/naming';
import { norm } from '../core/naming';
import { downloadBlob } from '../core/format';
import { toast, upsertClient, useStore } from '../store';
import { DropZone } from './DropZone';
import { ALL_COUNTRIES, NetworkCard } from './NetworkCard';
import type { NetClient } from '../core/network';
import { idbDel, idbGet, idbSet } from '../core/idb';
import { Card, Empty } from './ui';

const KEY = 'bqc.broadsign.v1';
const PAGE = 200;

/** El reporte se guarda en IndexedDB (aguanta toda la red); antes se guardaba en localStorage. */
async function loadSnapshot(): Promise<BsSnapshot | null> {
  try {
    const old = localStorage.getItem(KEY);
    if (old) {
      const s = JSON.parse(old) as BsSnapshot;
      await idbSet(KEY, s);
      localStorage.removeItem(KEY);
      return s;
    }
    return (await idbGet<BsSnapshot>(KEY)) ?? null;
  } catch {
    return null;
  }
}

/** Une varios reportes: la misma pantalla (Display Unit Id) se reemplaza por la versión más reciente. */
function mergeSnapshots(a: BsSnapshot | null, b: BsSnapshot): BsSnapshot {
  if (!a) return b;
  const map = new Map(a.units.map((u) => [u.id, u]));
  b.units.forEach((u) => map.set(u.id, u));
  return { generatedOn: b.generatedOn ?? a.generatedOn, snapshotFor: b.snapshotFor ?? a.snapshotFor, units: [...map.values()] };
}

interface Row {
  u: BsUnit;
  f: BsFrame;
  res: ResolvedFrame;
  client?: Client;
  customers: string[];
}

const ALL = '__all__';

export function BroadsignView() {
  const clients = useStore((s) => s.clients);
  const tol = useStore((s) => s.tolerancePx);
  const [snap, setSnap] = useState<BsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [customer, setCustomer] = useState(ALL);
  const [country, setCountry] = useState(ALL_COUNTRIES);
  const [owner, setOwner] = useState<NetClient | undefined>();
  const [q, setQ] = useState('');
  const [showInfo, setShowInfo] = useState(false);
  const [unitLimit, setUnitLimit] = useState(PAGE);
  const [probLimit, setProbLimit] = useState(PAGE);

  useEffect(() => {
    let alive = true;
    void loadSnapshot().then((s) => {
      if (alive) {
        setSnap(s);
        setLoading(false);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const addFiles = async (files: File[]) => {
    let next = snap;
    for (const f of files) {
      try {
        const s = parseLoopSnapshot(decodeText(await f.arrayBuffer()));
        next = mergeSnapshots(next, s);
        toast(`${f.name}: ${s.units.length} pantalla(s) leídas.`, 'ok');
      } catch (err) {
        toast(`${f.name}: ${err instanceof Error ? err.message : String(err)}`, 'error');
      }
    }
    if (!next) return;
    setSnap(next);
    setOwner(undefined);
    try {
      await idbSet(KEY, next);
    } catch {
      toast('No se pudo guardar el reporte en el navegador: se verá hasta que recargues la página.', 'warn');
    }
  };

  const unitCountries = useMemo(() => new Map((snap?.units ?? []).map((u) => [u.id, unitCountry(u)])), [snap]);
  const ownerIds = useMemo(() => (owner ? new Set(owner.units.map((u) => u.id)) : undefined), [owner]);

  /** Todas las filas (una por frame), con el cliente de la app que le corresponde. */
  const allRows = useMemo<Row[]>(() => {
    if (!snap) return [];
    // Con toda la red hay miles de pantallas y cientos de clientes: se calcula una vez por nombre.
    const byCustomer = new Map<string, Client | undefined>();
    const forCustomer = (c: string) => (byCustomer.has(c) ? byCustomer.get(c) : byCustomer.set(c, clientForCustomer(clients, c)).get(c));
    const named = clients.map((c) => ({ c, n: ` ${norm(c.name)} ` })).filter((x) => x.n.trim().length >= 3);
    return snap.units.flatMap((u) => {
      const customers = [...new Set(u.frames.flatMap((f) => f.ads.map((a) => a.customer)).filter(Boolean))];
      const un = ` ${norm(u.name)} `;
      const client = customers.map(forCustomer).find(Boolean) ?? named.find((x) => un.includes(x.n))?.c;
      return u.frames.map((f) => ({ u, f, res: resolveFrame(u, f, client), client, customers: [...new Set(f.ads.map((a) => a.customer))] }));
    });
  }, [snap, clients]);

  const customers = useMemo(() => {
    const m = new Map<string, Set<string>>();
    allRows.forEach((r) => r.customers.forEach((c) => (m.get(c) ?? m.set(c, new Set()).get(c)!).add(r.u.id)));
    return [...m.entries()].map(([name, units]) => ({ name, units: units.size })).sort((a, b) => b.units - a.units);
  }, [allRows]);

  const rows = useMemo(() => {
    const nq = norm(q);
    return allRows.filter(
      (r) =>
        (customer === ALL || r.customers.includes(customer)) &&
        (country === ALL_COUNTRIES || unitCountries.get(r.u.id) === country) &&
        (!ownerIds || ownerIds.has(r.u.id)) &&
        (!nq || norm(`${r.u.name} ${r.f.name} ${r.res.format}`).includes(nq)),
    );
  }, [allRows, customer, q, country, unitCountries, ownerIds]);

  useEffect(() => {
    setUnitLimit(PAGE);
    setProbLimit(PAGE);
  }, [rows]);

  /** Pantallas para la tarjeta de clientes de la red (respeta el cliente de Broadsign y la búsqueda, no el país). */
  const netUnits = useMemo(() => {
    if (!snap) return [];
    if (customer === ALL) return snap.units;
    const ids = new Set(allRows.filter((r) => r.customers.includes(customer)).map((r) => r.u.id));
    return snap.units.filter((u) => ids.has(u.id));
  }, [snap, allRows, customer]);

  const problems = useMemo<AdProblem[]>(() => {
    return rows.flatMap((r) => checkAds(r.u, r.f, r.res, tol).filter((p) => customer === ALL || p.ad.customer === customer));
  }, [rows, tol, customer]);
  const seriousProblems = problems.filter((p) => p.severity !== 'info');

  const summary = useMemo(() => {
    const m = new Map<string, { format: string; w?: number; h?: number; source: string; frames: number; units: Set<string> }>();
    rows.forEach((r) => {
      const k = `${r.res.format}|${r.res.width}|${r.res.height}`;
      const e = m.get(k) ?? { format: r.res.format, w: r.res.width, h: r.res.height, source: r.res.source, frames: 0, units: new Set<string>() };
      e.frames++;
      e.units.add(r.u.id);
      m.set(k, e);
    });
    return [...m.values()].sort((a, b) => b.frames - a.frames);
  }, [rows]);

  const units = useMemo(() => {
    const m = new Map<string, { u: BsUnit; frames: Row[] }>();
    rows.forEach((r) => (m.get(r.u.id) ?? m.set(r.u.id, { u: r.u, frames: [] }).get(r.u.id)!).frames.push(r));
    return [...m.values()].sort((a, b) => `${a.u.city} ${a.u.store}`.localeCompare(`${b.u.city} ${b.u.store}`));
  }, [rows]);

  const targetClient = useMemo(() => {
    const set = new Set(rows.map((r) => r.client?.id).filter(Boolean));
    return set.size === 1 ? clients.find((c) => c.id === [...set][0]) : undefined;
  }, [rows, clients]);

  const saveToClient = () => {
    if (!targetClient) return;
    const found = formatsFromRows(rows);
    const formats = [...targetClient.formats];
    let added = 0;
    let updated = 0;
    for (const f of found) {
      const i = formats.findIndex((x) => norm(x.name) === norm(f.name));
      if (i < 0) {
        formats.push(f);
        added++;
      } else if (formats[i].width !== f.width || formats[i].height !== f.height) {
        formats[i] = { ...formats[i], width: f.width, height: f.height };
        updated++;
      }
    }
    upsertClient({ ...targetClient, formats, updatedAt: new Date().toISOString() });
    toast(`${targetClient.code}: ${added} formato(s) nuevo(s), ${updated} actualizado(s).`, 'ok');
  };

  const label = [customer === ALL ? 'todos' : customer, country === ALL_COUNTRIES ? '' : country, owner?.name ?? ''].filter(Boolean).join(' ');
  const fileBase = `pantallas_broadsign_${norm(label).replace(/\s+/g, '_').toLowerCase()}`;

  const exportFrames = () => {
    const out: (string | number)[][] = [['País', 'Cliente de la pantalla', 'Cliente Broadsign', 'Cliente', 'Ciudad', 'Tienda', 'Display Unit', 'Display Unit Id', 'Configuración', 'Orientación', 'Frame', 'Frame Id', 'Formato', 'Ancho', 'Alto', 'Fuente de la medida', 'Artes en el frame', 'Problemas']];
    rows.forEach((r) => {
      const ps = checkAds(r.u, r.f, r.res, tol).filter((p) => p.severity !== 'info');
      out.push([unitCountries.get(r.u.id) ?? '', unitOwner(r.u.name), r.customers.join(' / '), r.client?.code ?? '', r.u.city, r.u.store, r.u.name, r.u.id, r.u.layout, orientationOf(r.u.name), r.f.name, r.f.id, r.res.format, r.res.width ?? '', r.res.height ?? '', r.res.source, r.f.ads.map((a) => a.adName).join(' | '), ps.map((p) => `${p.ad.adName}: ${p.text}`).join(' | ')]);
    });
    downloadBlob(toExcelCSV(out), `${fileBase}.csv`);
  };

  const exportSummary = () => {
    const out: (string | number)[][] = [['Formato', 'Ancho', 'Alto', 'Frames', 'Pantallas', 'Fuente de la medida']];
    summary.forEach((s) => out.push([s.format, s.w ?? '', s.h ?? '', s.frames, s.units.size, s.source]));
    out.push([]);
    out.push(['Problemas', 'Ciudad', 'Tienda', 'Frame', 'Arte', 'Detalle']);
    seriousProblems.forEach((p) => out.push([p.severity === 'critical' ? 'Error' : 'Revisar', p.unit.city, p.unit.store, p.frame.name, p.ad.adName, p.text]));
    downloadBlob(toExcelCSV(out), `${fileBase}_resumen.csv`);
  };

  const copySummary = async () => {
    const lines = [`*Pantallas en Broadsign — ${label}*`, `${units.length} pantalla(s) · ${rows.length} frame(s)`, ''];
    summary.forEach((s) => lines.push(`• ${s.format}: ${s.w && s.h ? `${s.w}×${s.h}` : 'sin medida'} — ${s.frames} frame(s) en ${s.units.size} pantalla(s)`));
    if (seriousProblems.length) {
      lines.push('', `*Artes con medida que no corresponde (${seriousProblems.length})*`);
      seriousProblems.forEach((p) => lines.push(`❌ ${p.unit.city} ${p.unit.store} · ${p.frame.name}: ${p.ad.adName} — ${p.text}`));
    }
    await navigator.clipboard.writeText(lines.join('\n')).catch(() => undefined);
    toast('Resumen copiado.', 'ok');
  };

  const missing = summary.filter((s) => s.source === 'sin medida');

  return (
    <div className="space-y-4">
      <DropZone
        onFiles={(f) => void addFiles(f)}
        accept=".csv,text/csv"
        title="Arrastra el Loop Snapshot Report de Broadsign (CSV)"
        subtitle="Broadsign Control Administrator → Display Units → selecciona las pantallas → Loop Snapshot → exportar en CSV. Puedes sumar varios reportes."
        compact={!!snap}
      />

      {loading ? (
        <Card>
          <p className="text-sm text-slate-400">Cargando el reporte guardado…</p>
        </Card>
      ) : snap ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <select className="input !py-1.5 sm:!w-auto" value={customer} onChange={(e) => setCustomer(e.target.value)} aria-label="Cliente en Broadsign">
              <option value={ALL}>Todos los clientes ({snap.units.length} pantallas)</option>
              {customers.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name} ({c.units} pantallas)
                </option>
              ))}
            </select>
            <label className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input className="input !py-1.5 !pl-9" placeholder="Buscar ciudad, tienda, frame o formato…" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <span className="chip">{snap.snapshotFor ? `Programación del ${snap.snapshotFor}` : 'Loop Snapshot'}</span>
            <button
              type="button"
              className="btn-ghost !px-2 !py-1.5"
              title="Borrar el reporte cargado"
              onClick={() => {
                void idbDel(KEY);
                setSnap(null);
                setOwner(undefined);
              }}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>

          <NetworkCard units={netUnits} country={country} onCountry={setCountry} selected={owner} onSelect={setOwner} />

          <Card
            title={`Medidas por formato · ${units.length} pantalla(s), ${rows.length} frame(s)`}
            icon={<MonitorSmartphone className="h-4 w-4 text-accent" />}
            actions={
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" className="btn-ghost !py-1.5 text-xs" onClick={() => void copySummary()}>
                  <Copy className="h-3.5 w-3.5" /> Copiar resumen
                </button>
                <button type="button" className="btn-ghost !py-1.5 text-xs" onClick={exportSummary}>
                  <FileSpreadsheet className="h-3.5 w-3.5" /> Excel resumen
                </button>
                <button type="button" className="btn-primary !py-1.5 text-xs" onClick={exportFrames}>
                  <FileSpreadsheet className="h-3.5 w-3.5" /> Excel por pantalla
                </button>
              </div>
            }
          >
            <div className="overflow-x-auto rounded-xl border border-white/[0.06]">
              <table className="w-full text-left text-[12px]">
                <thead className="bg-white/[0.03] text-[10px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Formato</th>
                    <th className="px-3 py-2">Medida</th>
                    <th className="px-3 py-2">Frames</th>
                    <th className="px-3 py-2">Pantallas</th>
                    <th className="px-3 py-2">Fuente</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.map((s) => (
                    <tr key={`${s.format}${s.w}${s.h}`} className="border-t border-white/[0.04]">
                      <td className="px-3 py-1.5 font-medium text-slate-100">{s.format}</td>
                      <td className={`px-3 py-1.5 font-mono ${s.w ? 'text-cyan-200' : 'text-amber-300'}`}>{s.w && s.h ? `${s.w}×${s.h}` : 'sin medida'}</td>
                      <td className="px-3 py-1.5 font-mono text-slate-300">{s.frames}</td>
                      <td className="px-3 py-1.5 font-mono text-slate-300">{s.units.size}</td>
                      <td className="px-3 py-1.5 text-[11px] text-slate-400">{s.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {missing.length > 0 && (
              <p className="mt-2 text-[11px] text-amber-300">
                Hay formatos sin medida: regístralos en “Clientes y pantallas” con ese nombre ({missing.map((m) => m.format).join(', ')}) y se completarán solos.
              </p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
              {targetClient ? (
                <button type="button" className="btn-ghost !py-1.5 text-xs" onClick={saveToClient}>
                  <Save className="h-3.5 w-3.5" /> Guardar estas medidas en {targetClient.code}
                </button>
              ) : (
                <span>Elige un cliente arriba para guardar sus medidas en “Clientes y pantallas”{rows.some((r) => !r.client) ? ' (si no aparece, créalo con el mismo nombre que en Broadsign)' : ''}.</span>
              )}
              <span>La medida se deduce de HH/VV en el nombre de la pantalla, del tipo de frame (P1 = completa, P2.1 = media, Banner) y de lo registrado en el cliente.</span>
            </div>
          </Card>

          <Card
            title={`Artes programados en un frame de otra medida (${seriousProblems.length})`}
            icon={<AlertTriangle className={`h-4 w-4 ${seriousProblems.length ? 'text-warn' : 'text-ok'}`} />}
            actions={
              <button type="button" className="chip hover:border-accent/50" onClick={() => setShowInfo((v) => !v)}>
                {showInfo ? 'Ocultar diferencias menores' : `Ver diferencias menores (${problems.length - seriousProblems.length})`}
              </button>
            }
          >
            {(showInfo ? problems : seriousProblems).length ? (
              <ul className="space-y-1.5">
                {(showInfo ? problems : seriousProblems).slice(0, probLimit).map((p, i) => (
                  <li key={i} className={`rounded-lg border px-3 py-2 text-[12px] ${p.severity === 'critical' ? 'border-bad/30 bg-bad/10' : p.severity === 'warning' ? 'border-warn/30 bg-warn/10' : 'border-white/[0.06]'}`}>
                    <p className="font-medium text-slate-100">
                      {p.unit.city} · {p.unit.store} <span className="text-slate-400">({p.unit.layout})</span> · frame {p.frame.name}
                    </p>
                    <p className="break-all font-mono text-[11px] text-cyan-200">{p.ad.adName}</p>
                    <p className={`text-[11px] ${p.severity === 'critical' ? 'text-red-300' : p.severity === 'warning' ? 'text-amber-300' : 'text-slate-400'}`}>{p.text}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-emerald-300">Todos los artes con medida en el nombre coinciden con su frame.</p>
            )}
            {(showInfo ? problems : seriousProblems).length > probLimit && (
              <button type="button" className="btn-ghost mt-2 !py-1.5 text-xs" onClick={() => setProbLimit((l) => l + PAGE)}>
                Ver más ({(showInfo ? problems : seriousProblems).length - probLimit} restantes; todos van en el Excel resumen)
              </button>
            )}
            <p className="mt-2 text-[10px] text-slate-500">Solo se revisan los artes que traen la medida (p. ej. “960 X 1080”) o HH/VV en el nombre.</p>
          </Card>

          <Card title={`Pantallas (${units.length})`}>
            <div className="divide-y divide-white/[0.05]">
              {units.slice(0, unitLimit).map(({ u, frames }) => (
                <div key={u.id} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-start sm:gap-4">
                  <div className="min-w-0 sm:w-72 sm:shrink-0">
                    <p className="text-[12px] font-medium text-slate-100">
                      {u.city && <span className="text-slate-400">{u.city} · </span>}
                      {u.store || u.name}
                    </p>
                    <p className="font-mono text-[10px] text-slate-500">
                      {u.layout || '—'} · id {u.id}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {frames.map((r) => (
                      <span key={r.f.id} className={`chip !text-[10px] ${r.res.width ? '' : 'text-amber-300'}`} title={`${r.res.format} · ${r.res.source}\n${r.f.ads.map((a) => a.adName).join('\n')}`}>
                        {r.f.name} <span className="text-cyan-200">{r.res.width ? `${r.res.width}×${r.res.height}` : '?'}</span>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {units.length > unitLimit && (
              <button type="button" className="btn-ghost mt-2 !py-1.5 text-xs" onClick={() => setUnitLimit((l) => l + PAGE)}>
                Ver más ({units.length - unitLimit} restantes; todas van en el Excel por pantalla)
              </button>
            )}
          </Card>
        </>
      ) : (
        <Card>
          <Empty
            icon={<MonitorSmartphone className="h-10 w-10" />}
            title="Sin reporte de Broadsign"
            text="Carga el Loop Snapshot Report (CSV) para ver las medidas de todas las pantallas o de un cliente, descargarlo en Excel, guardar las medidas en el cliente y detectar artes programados en un frame de otra medida."
          />
        </Card>
      )}
    </div>
  );
}
