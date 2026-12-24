import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Archive, ArrowDownRight, ArrowUpRight, Copy, Download, Search, Trash2, Upload } from 'lucide-react';
import { DropZone } from './DropZone';
import { Card, ProgressBar } from './ui';
import { fastZip } from '../core/fastZip';
import { toast, useStore } from '../store';
import { guessClient } from '../core/deliveryRules';
import {
  agoEs,
  DEFAULT_THRESHOLDS,
  LEVEL_LABEL,
  levelOf,
  generatedDate,
  fetchFolderReport,
  loadPublishedReport,
  loadReports,
  parseNetworkCsv,
  readText,
  readNetworkPdf,
  saveReports,
  statusEs,
  type NetLevel,
  type NetPlayer,
  type NetReport,
  type NetThresholds,
} from '../core/networkStatus';

const TH_KEY = 'bqc.netth.v1';
const loadTh = (): NetThresholds => {
  try {
    return { ...DEFAULT_THRESHOLDS, ...JSON.parse(localStorage.getItem(TH_KEY) ?? '{}') };
  } catch {
    return DEFAULT_THRESHOLDS;
  }
};

// Celda de nivel con fondo de color, como en el tablero de conectividad.
const LEVEL_CELL: Record<NetLevel, string> = {
  critico: 'bg-red-600 text-snow',
  alerta: 'bg-amber-500 text-ink-950',
  habitual: 'bg-emerald-600/80 text-snow',
};

type Row = NetPlayer & { level: NetLevel };
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const isOnline = (p: NetPlayer) => /^online$/i.test(p.status);

export function NetworkView() {
  const clients = useStore((s) => s.clients);
  const [report, setReport] = useState<NetReport>();
  const [previous, setPrevious] = useState<NetReport>();
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const [th, setTh] = useState<NetThresholds>(loadTh);
  const [country, setCountry] = useState('');
  const [client, setClient] = useState('');
  const [level, setLevel] = useState<NetLevel | ''>('');
  const [q, setQ] = useState('');
  const [clientQ, setClientQ] = useState('');
  const [limit, setLimit] = useState(300);
  const [onlyTable, setOnlyTable] = useState(false);

  useEffect(() => {
    // Se muestra el reporte más nuevo: el que se subió en este equipo o el publicado en la app.
    // Se muestra el reporte más nuevo: el de la carpeta compartida (versión OneDrive), el publicado o el subido en este equipo.
    void (async () => {
      const [{ current, previous }, published, folderFile] = await Promise.all([loadReports(), loadPublishedReport(), fetchFolderReport()]);
      let fromFolder: NetReport | undefined;
      if (folderFile) {
        try {
          fromFolder = { ...(await parseFile(folderFile)), origin: 'carpeta' };
        } catch (e) {
          setErr(`No se pudo leer "${folderFile.name}" de la carpeta Reporte de red: ${e instanceof Error ? e.message : String(e)}`);
        } finally {
          setBusy(null);
        }
      }
      const all = [fromFolder, published, current].filter((r): r is NetReport => !!r).sort((a, b) => generatedDate(b) - generatedDate(a));
      if (!all.length) return;
      const top = all[0];
      setReport(top);
      const older = all.find((r) => r.generatedOn !== top.generatedOn) ?? (top === current ? previous : undefined);
      if (older) setPrevious(older);
      // El de la carpeta queda guardado como último visto, para comparar mañana.
      if (top === fromFolder && (!current || current.generatedOn !== top.generatedOn)) void saveReports(top, current ?? previous);
    })();
  }, []);
  useEffect(() => localStorage.setItem(TH_KEY, JSON.stringify(th)), [th]);
  useEffect(() => setLimit(300), [country, client, level, q]);

  async function parseFile(f: File): Promise<NetReport> {
    return /\.pdf$/i.test(f.name)
      ? await readNetworkPdf(f, (p) => setBusy(p))
      : { ...parseNetworkCsv(await readText(f), (name) => guessClient(name.replace(/_/g, ' '), clients)?.code ?? ''), fileName: f.name, loadedAt: Date.now() };
  }

  const load = async (files: File[]) => {
    const f = files.find((x) => /\.(pdf|csv|txt)$/i.test(x.name));
    if (!f) return toast('Sube el reporte de Broadsign en PDF ("Network Status Report") o en CSV.', 'warn');
    setBusy(0);
    setErr('');
    try {
      const r: NetReport = { ...(await parseFile(f)), origin: 'equipo' };
      if (!r.players.length) throw new Error('El archivo no trae players.');
      const prev = report && report.fileName !== r.fileName ? report : previous;
      setPrevious(prev);
      setReport(r);
      setClient('');
      await saveReports(r, prev);
      toast(`${r.players.length.toLocaleString('es-CO')} players cargados.`, 'ok');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErr(`No se pudo leer "${f.name}": ${msg}`);
      toast('No se pudo leer el reporte.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const all: Row[] = useMemo(() => (report?.players ?? []).map((p) => ({ ...p, level: levelOf(p, th) })), [report, th]);
  const countries = useMemo(() => count(all, (p) => p.country || '—'), [all]);
  const byCountry = useMemo(() => (country ? all.filter((p) => (p.country || '—') === country) : all), [all, country]);

  const clientStats = useMemo(() => {
    const m = new Map<string, { name: string; total: number; online: number; crit: number; alert: number }>();
    for (const p of byCountry) {
      const s = m.get(p.client) ?? { name: p.client, total: 0, online: 0, crit: 0, alert: 0 };
      s.total++;
      if (isOnline(p)) s.online++;
      if (p.level === 'critico') s.crit++;
      if (p.level === 'alerta') s.alert++;
      m.set(p.client, s);
    }
    return [...m.values()].sort((a, b) => b.crit - a.crit || b.alert - a.alert || b.total - a.total);
  }, [byCountry]);

  const scope = useMemo(() => (client ? byCountry.filter((p) => p.client === client) : byCountry), [byCountry, client]);
  const rows = useMemo(() => {
    const t = q.trim().toUpperCase();
    return scope
      .filter((p) => (!level || p.level === level) && (!t || `${p.name} ${p.client} ${p.site} ${p.version}`.toUpperCase().includes(t)))
      .sort((a, b) => (b.lastMin ?? 1e12) - (a.lastMin ?? 1e12));
  }, [scope, level, q]);

  const stats = useMemo(() => {
    const s = { total: scope.length, online: 0, mia: 0, offline: 0, crit: 0, alert: 0, habit: 0, clients: new Set<string>() };
    for (const p of scope) {
      s.clients.add(p.client);
      if (isOnline(p)) s.online++;
      else if (/missing/i.test(p.status)) s.mia++;
      else s.offline++;
      if (p.level === 'critico') s.crit++;
      else if (p.level === 'alerta') s.alert++;
      else s.habit++;
    }
    return s;
  }, [scope]);

  // Cambios frente al reporte anterior (mismo Player ID).
  const changes = useMemo(() => {
    if (!previous) return undefined;
    const prev = new Map(previous.players.map((p) => [p.id, p]));
    const ids = new Set(scope.map((p) => p.id));
    const fell: Row[] = [];
    const back: Row[] = [];
    for (const p of scope) {
      const o = prev.get(p.id);
      if (!o) continue;
      if (isOnline(o) && !isOnline(p)) fell.push(p);
      if (!isOnline(o) && isOnline(p)) back.push(p);
    }
    const gone = previous.players.filter((p) => !ids.has(p.id) && (!client || p.client === client) && (!country || (p.country || '—') === country)).length;
    const added = scope.filter((p) => !prev.has(p.id)).length;
    return { fell, back, gone, added };
  }, [previous, scope, client, country]);

  const versions = useMemo(() => count(scope, (p) => p.version || '—').slice(0, 8), [scope]);

  const copyCritical = async () => {
    const crit = scope.filter((p) => p.level === 'critico').sort((a, b) => a.client.localeCompare(b.client) || (b.lastMin ?? 0) - (a.lastMin ?? 0));
    if (!crit.length) return toast('No hay pantallas en nivel crítico con este filtro.', 'info');
    const groups = new Map<string, Row[]>();
    for (const p of crit) groups.set(p.client, [...(groups.get(p.client) ?? []), p]);
    const lines = [`Pantallas en nivel crítico (más de ${th.criticalDays} días sin reportar) · ${report?.generatedOn || new Date(report?.loadedAt ?? 0).toLocaleString('es-CO')}`, ''];
    for (const [c, list] of groups) {
      lines.push(`${c} (${list.length})`);
      for (const p of list) lines.push(`- ${p.name} · ${statusEs(p.status)} · sin reportar ${agoEs(p.lastMin)}`);
      lines.push('');
    }
    await navigator.clipboard.writeText(lines.join('\n'));
    toast(`${crit.length} pantallas críticas copiadas.`, 'ok');
  };

  const downloadCsv = () => saveBlob(csvBlob(rows), `estado_red_${safeName(client || country || 'todos')}.csv`);

  const clear = async () => {
    setReport(undefined);
    setPrevious(undefined);
    try {
      indexedDB.deleteDatabase('bqc-network');
    } catch {
      /* nada */
    }
  };

  const zipByClient = async () => {
    if (!all.length) return;
    setBusy(0);
    try {
      const groups = new Map<string, Row[]>();
      for (const p of byCountry) groups.set(p.client, [...(groups.get(p.client) ?? []), p]);
      const files = [...groups.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([c, list]) => ({ name: `${safeName(c)}.csv`, blob: csvBlob(list.sort((a, b) => (b.lastMin ?? 1e12) - (a.lastMin ?? 1e12))) }));
      const zip = await fastZip(files, (x) => setBusy(x / 100));
      saveBlob(zip, `estado_red_por_cliente${country ? '_' + safeName(country) : ''}.zip`);
      toast(`${files.length} archivos (uno por cliente) en el ZIP.`, 'ok');
    } finally {
      setBusy(null);
    }
  };

  const fileInput = useRef<HTMLInputElement>(null);
  const sidebar = useMemo(() => [...clientStats].sort((a, b) => a.name.localeCompare(b.name)), [clientStats]);
  const topClients = useMemo(() => [...clientStats].sort((a, b) => b.total - a.total).slice(0, 15), [clientStats]);
  const shown = Math.min(limit, rows.length);

  return (
    <div className="space-y-3">
      <input
        ref={fileInput}
        type="file"
        accept=".pdf,.csv,.txt,application/pdf,text/csv"
        hidden
        onChange={(e) => (e.target.files?.length ? void load([...e.target.files]) : undefined, (e.target.value = ''))}
      />

      {/* Barra superior, como el tablero de conectividad */}
      <div className="grid gap-3 lg:grid-cols-[1.3fr_1fr_1fr]">
        <div className="glass p-3">
          <div className="label">Subir tu archivo (PDF o CSV de Broadsign)</div>
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn-ghost py-1.5" onClick={() => fileInput.current?.click()} disabled={busy !== null}>
              <Upload className="h-4 w-4" /> Seleccionar archivo
            </button>
            <span className="min-w-0 truncate text-xs text-slate-400">
              {report ? `${report.fileName}: ${all.length.toLocaleString('es-CO')} filas, ${clientStats.length} clientes` : 'Ningún archivo'}
            </span>
          </div>
          {report && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-md border border-amber-400/40 bg-amber-400/10 px-2 py-0.5 font-semibold text-amber-200">
                Reporte del {report.generatedOn || new Date(report.loadedAt).toLocaleString('es-CO')}
              </span>
              <span className="text-slate-500">{report.origin === 'carpeta' ? 'de la carpeta compartida (Reporte de red)' : report.loadedAt ? 'subido en este equipo' : 'publicado en la app'}</span>
              {report.summary && <span className="text-slate-500"> Salud de la red según Broadsign: {report.summary.health} %</span>}
            </div>
          )}
        </div>
        <div className="glass p-3">
          <div className="label">Buscar en la tabla</div>
          <div className="flex gap-2">
            <span className="relative flex-1">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input className="input py-1.5 pl-7" placeholder="Player, cliente, versión…" value={q} onChange={(e) => setQ(e.target.value)} />
            </span>
            <button className={`btn-ghost py-1.5 ${onlyTable ? 'border-accent/60 text-cyan-200' : ''}`} onClick={() => setOnlyTable(!onlyTable)} disabled={!report}>
              {onlyTable ? 'Ver todo' : 'Ver solo la tabla'}
            </button>
          </div>
        </div>
        <div className="glass flex flex-wrap items-end gap-2 p-3">
          <button className="btn-ghost py-1.5" onClick={() => void zipByClient()} disabled={!report || busy !== null} title="Un archivo por cliente (se abren en Excel), todos en un ZIP">
            <Archive className="h-4 w-4" /> Descargar todos separados (ZIP)
          </button>
          <button className="btn-ghost py-1.5" onClick={downloadCsv} disabled={!report} title="La tabla con el filtro actual, en un archivo que abre Excel">
            <Download className="h-4 w-4" /> Tabla
          </button>
          <button className="btn-ghost py-1.5" onClick={() => void copyCritical()} disabled={!report} title="Copia las pantallas críticas agrupadas por cliente, para soporte">
            <Copy className="h-4 w-4" /> Copiar críticos
          </button>
          <button className="btn-ghost py-1.5" onClick={() => void clear()} disabled={!report} title="Quitar el reporte de este equipo">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {err && (
        <div className="glass p-3">
          <p className="text-sm text-red-300">{err}</p>
          <p className="mt-1 text-xs text-slate-400">Si vuelve a pasar, envía una captura de este mensaje.</p>
        </div>
      )}
      {busy !== null && (
        <div className="glass p-3">
          <ProgressBar value={busy * 100} label={`Procesando… ${Math.round(busy * 100)}%`} />
        </div>
      )}

      {!report ? (
        busy === null && (
          <DropZone
            accept=".pdf,.csv,.txt,application/pdf,text/csv"
            title="Arrastra el reporte de estado de la red"
            subtitle='"Network Status Report" de Broadsign en PDF, o el CSV. Se lee en este equipo: no se sube a ningún lado. Al subir uno nuevo se compara con el anterior.'
            onFiles={(f) => void load(f)}
          />
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
            {countries.length > 1 &&
              [['', all.length] as [string, number], ...countries].map(([c, n]) => (
                <button
                  key={c || 'all'}
                  onClick={() => {
                    setCountry(c);
                    setClient('');
                  }}
                  className={`rounded-full border px-3 py-1 transition ${country === c ? 'border-accent/60 bg-accent/15 text-cyan-200' : 'border-white/10 hover:text-slate-200'}`}
                >
                  {c || 'Todos los países'} <span className="opacity-60">{n.toLocaleString('es-CO')}</span>
                </button>
              ))}
            <span className="ml-auto flex items-center gap-1.5">
              Alerta desde
              <input type="number" min={0} className="input w-14 px-2 py-0.5" value={th.alertHours} onChange={(e) => setTh({ ...th, alertHours: Math.max(0, +e.target.value || 0) })} />
              h · Crítico desde
              <input type="number" min={1} className="input w-14 px-2 py-0.5" value={th.criticalDays} onChange={(e) => setTh({ ...th, criticalDays: Math.max(1, +e.target.value || 1) })} />
              días sin reportar
            </span>
          </div>

          <div className={`grid gap-3 ${onlyTable ? '' : 'lg:grid-cols-[210px_1fr]'}`}>
            {!onlyTable && (
              <div className="glass p-2 lg:sticky lg:top-36 lg:self-start">
                <input className="input mb-1.5 px-2 py-1 text-xs" placeholder="Buscar cliente" value={clientQ} onChange={(e) => setClientQ(e.target.value)} />
                <div className="scroll-thin max-h-72 overflow-y-auto lg:max-h-[calc(100vh-13rem)]">
                  <SideBtn active={!client} onClick={() => setClient('')} name="Todos los clientes" total={byCountry.length} crit={0} />
                  {sidebar
                    .filter((c) => !clientQ || c.name.toUpperCase().includes(clientQ.toUpperCase()))
                    .map((c) => (
                      <SideBtn key={c.name} active={client === c.name} onClick={() => setClient(client === c.name ? '' : c.name)} name={c.name} total={c.total} crit={c.crit} />
                    ))}
                </div>
              </div>
            )}

            <div className="min-w-0 space-y-3">
              {!onlyTable && (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
                    <Stat label="Registros" value={stats.total} />
                    <Stat label="Clientes" value={stats.clients.size} />
                    <Stat label="Registros en línea" value={`${pct(stats.online, stats.total).toLocaleString('es-CO')} %`} />
                    <Stat label="Crítico" value={stats.crit} onClick={() => setLevel(level === 'critico' ? '' : 'critico')} active={level === 'critico'} />
                    <Stat label="Alerta" value={stats.alert} onClick={() => setLevel(level === 'alerta' ? '' : 'alerta')} active={level === 'alerta'} />
                    <Stat label="Habitual" value={stats.habit} onClick={() => setLevel(level === 'habitual' ? '' : 'habitual')} active={level === 'habitual'} />
                  </div>

                  <div className="grid gap-3 lg:grid-cols-3">
                    <Bars
                      title={client ? `Registros de ${client}` : 'Registros por cliente'}
                      items={(client ? clientStats.filter((c) => c.name === client) : topClients).map((c) => ({ label: c.name, value: c.total, onClick: () => setClient(c.name) }))}
                    />
                    <Bars
                      title="Registros por estado"
                      items={[
                        { label: 'Online', value: stats.online },
                        { label: 'Missing in Action', value: stats.mia },
                        { label: 'Offline', value: stats.offline },
                      ]}
                    />
                    <Bars
                      title="Equipos por nivel"
                      items={[
                        { label: 'Habitual', value: stats.habit, onClick: () => setLevel('habitual') },
                        { label: 'Crítico', value: stats.crit, onClick: () => setLevel('critico') },
                        { label: 'Alerta', value: stats.alert, onClick: () => setLevel('alerta') },
                      ]}
                    />
                  </div>
                </>
              )}

              <div className="glass p-3">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <h3 className="text-xs font-semibold text-slate-100">
                    {client || 'Todos los clientes'}: {rows.length.toLocaleString('es-CO')} filas{' '}
                    {rows.length > shown && <span className="font-normal text-slate-400">(se muestran {shown.toLocaleString('es-CO')})</span>}
                  </h3>
                  <span className="ml-auto flex gap-1">
                    {(['', 'critico', 'alerta', 'habitual'] as const).map((l) => (
                      <button
                        key={l || 'all'}
                        onClick={() => setLevel(l)}
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] ${level === l ? 'border-accent/60 bg-accent/15 text-cyan-200' : 'border-white/10 text-slate-400'}`}
                      >
                        {l ? LEVEL_LABEL[l] : 'Todos'}
                      </button>
                    ))}
                  </span>
                </div>
                <div className={`scroll-thin overflow-auto ${onlyTable ? 'max-h-[calc(100vh-14rem)]' : 'max-h-[560px]'}`}>
                  <table className="w-full text-left text-[11px]">
                    <thead className="sticky top-0 z-10 bg-ink-900 text-[10px] font-semibold text-slate-300">
                      <tr className="border-b border-white/10">
                        {['Cliente', 'Carpeta', 'Player Name', 'Status', 'Nivel', 'Last Poll', 'Version'].map((h) => (
                          <th key={h} className="whitespace-nowrap px-2 py-1.5">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice(0, shown).map((p) => (
                        <tr key={p.id} className="border-b border-white/[0.04] hover:bg-white/[0.03]">
                          <td className="whitespace-nowrap px-2 py-1 text-slate-200">{p.client}</td>
                          <td className="whitespace-nowrap px-2 py-1 text-slate-400">{p.site}</td>
                          <td className="min-w-[260px] max-w-[460px] px-2 py-1 text-slate-200">{p.name}</td>
                          <td className="whitespace-nowrap px-2 py-1 text-slate-300">{p.status}</td>
                          <td className="px-1 py-0.5">
                            <span className={`block rounded px-2 py-1 text-center text-[10px] font-semibold ${LEVEL_CELL[p.level]}`}>{LEVEL_LABEL[p.level]}</span>
                          </td>
                          <td className="whitespace-nowrap px-2 py-1 text-slate-300">{p.lastPoll || '—'}</td>
                          <td className="whitespace-nowrap px-2 py-1 font-mono text-slate-400">{p.version}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {rows.length > shown && (
                  <button className="btn-ghost mt-2 w-full py-1.5 text-xs" onClick={() => setLimit(limit + 700)}>
                    Ver más ({(rows.length - shown).toLocaleString('es-CO')} restantes)
                  </button>
                )}
              </div>

              {!onlyTable && (
                <div className="grid gap-3 lg:grid-cols-2">
                  {changes ? (
                    <Card title="Desde el reporte anterior">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <ChangeList
                          icon={<ArrowDownRight className="h-4 w-4 text-red-400" />}
                          title={`Se desconectaron (${changes.fell.length})`}
                          list={changes.fell}
                          empty="Ninguna pantalla se cayó."
                        />
                        <ChangeList icon={<ArrowUpRight className="h-4 w-4 text-emerald-400" />} title={`Volvieron (${changes.back.length})`} list={changes.back} empty="Ninguna volvió." />
                      </div>
                      {(changes.added > 0 || changes.gone > 0) && (
                        <p className="mt-2 text-xs text-slate-400">
                          {changes.added > 0 && `${changes.added} players nuevos. `}
                          {changes.gone > 0 && `${changes.gone} players ya no aparecen.`}
                        </p>
                      )}
                    </Card>
                  ) : (
                    <Card title="Desde el reporte anterior">
                      <p className="text-xs text-slate-400">Cuando subas el próximo reporte, aquí verás qué pantallas se desconectaron y cuáles volvieron.</p>
                    </Card>
                  )}
                  <Bars title="Versión del player" items={versions.map(([v, n]) => ({ label: v, value: n, onClick: () => setQ(v) }))} />
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function count<T>(list: T[], key: (x: T) => string): [string, number][] {
  const m = new Map<string, number>();
  for (const x of list) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

function Stat({ label, value, onClick, active }: { label: string; value: number | string; onClick?: () => void; active?: boolean }) {
  const C = onClick ? 'button' : 'div';
  return (
    <C onClick={onClick} className={`glass border-t-2 border-t-amber-400/80 px-3 py-2.5 text-left ${active ? 'ring-1 ring-accent/60' : ''}`}>
      <div className="text-[10px] text-slate-400">{label}</div>
      <div className="mt-0.5 text-xl font-semibold text-slate-100">{typeof value === 'number' ? value.toLocaleString('es-CO') : value}</div>
    </C>
  );
}

function Bars({ title, items }: { title: string; items: { label: string; value: number; onClick?: () => void }[] }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="glass p-3">
      <h4 className="mb-2 text-xs font-semibold text-slate-100">{title}</h4>
      <div className="space-y-1">
        {items.map((i) => (
          <button key={i.label} onClick={i.onClick} disabled={!i.onClick} className="flex w-full items-center gap-2 text-left text-[11px] enabled:hover:text-cyan-200 disabled:cursor-default">
            <span className="w-[38%] truncate text-slate-300" title={i.label}>
              {i.label}
            </span>
            <span className="h-2.5 flex-1">
              <span className="block h-full rounded-sm bg-sky-500/90" style={{ width: `${(i.value / max) * 100}%`, minWidth: i.value ? 2 : 0 }} />
            </span>
            <span className="w-12 text-right font-mono text-slate-400">{i.value.toLocaleString('es-CO')}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function SideBtn({ name, total, crit, active, onClick }: { name: string; total: number; crit: number; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[11px] transition ${active ? 'bg-sky-500/80 text-snow' : 'text-slate-300 hover:bg-white/[0.05]'}`}
    >
      <span className="min-w-0 flex-1 truncate" title={name}>
        {name}
      </span>
      {crit > 0 && !active && (
        <span className="rounded bg-bad/25 px-1 font-mono text-[9px] text-red-300" title={`${crit} en nivel crítico`}>
          {crit}
        </span>
      )}
      <span className="font-mono text-[10px] opacity-70">{total.toLocaleString('es-CO')}</span>
    </button>
  );
}

function csvBlob(list: Row[]): Blob {
  const head = ['Cliente', 'País', 'Carpeta', 'Player Name', 'Status', 'Nivel', 'Last Poll', 'Sin reportar', 'Version'];
  const esc = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const body = list.map((p) => [p.client, p.country, p.site, p.name, p.status, LEVEL_LABEL[p.level], p.lastPoll, agoEs(p.lastMin), p.version].map(esc).join(';'));
  return new Blob(['\uFEFF' + [head.join(';'), ...body].join('\r\n')], { type: 'text/csv;charset=utf-8' });
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'sin_nombre';

function saveBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function ChangeList({ icon, title, list, empty }: { icon: ReactNode; title: string; list: Row[]; empty: string }) {
  const [all, setAll] = useState(false);
  return (
    <div className="rounded-xl border border-white/[0.06] bg-ink-950/40 p-3">
      <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-200">
        {icon}
        {title}
      </h4>
      {!list.length ? (
        <p className="text-xs text-slate-500">{empty}</p>
      ) : (
        <ul className="scroll-thin max-h-56 space-y-1 overflow-y-auto text-xs">
          {(all ? list : list.slice(0, 15)).map((p) => (
            <li key={p.id} className="text-slate-300">
              <span className="text-slate-500">{p.client} · </span>
              {p.name}
            </li>
          ))}
          {list.length > 15 && !all && (
            <li>
              <button className="text-cyan-300 hover:underline" onClick={() => setAll(true)}>
                Ver las {list.length}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
