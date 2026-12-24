import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Activity, ArrowDownRight, ArrowUpRight, Copy, Download, Search, Trash2 } from 'lucide-react';
import { DropZone } from './DropZone';
import { Card, Empty, ProgressBar } from './ui';
import { toast, useStore } from '../store';
import { guessClient } from '../core/deliveryRules';
import {
  agoEs,
  DEFAULT_THRESHOLDS,
  LEVEL_LABEL,
  levelOf,
  loadReports,
  parseNetworkCsv,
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

const LEVEL_STYLE: Record<NetLevel, string> = {
  critico: 'bg-bad/20 text-red-300 border-bad/50',
  alerta: 'bg-warn/15 text-amber-300 border-warn/40',
  habitual: 'bg-ok/10 text-emerald-300 border-ok/30',
};
const LEVEL_COLOR: Record<NetLevel, string> = { critico: '#EF4444', alerta: '#F59E0B', habitual: '#10B981' };

type Row = NetPlayer & { level: NetLevel };
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const isOnline = (p: NetPlayer) => /^online$/i.test(p.status);

export function NetworkView() {
  const clients = useStore((s) => s.clients);
  const [report, setReport] = useState<NetReport>();
  const [previous, setPrevious] = useState<NetReport>();
  const [busy, setBusy] = useState<number | null>(null);
  const [th, setTh] = useState<NetThresholds>(loadTh);
  const [country, setCountry] = useState('');
  const [client, setClient] = useState('');
  const [level, setLevel] = useState<NetLevel | ''>('');
  const [q, setQ] = useState('');
  const [clientQ, setClientQ] = useState('');
  const [limit, setLimit] = useState(200);

  useEffect(() => {
    void loadReports().then(({ current, previous }) => {
      if (current) setReport(current);
      if (previous) setPrevious(previous);
    });
  }, []);
  useEffect(() => localStorage.setItem(TH_KEY, JSON.stringify(th)), [th]);
  useEffect(() => setLimit(200), [country, client, level, q]);

  const load = async (files: File[]) => {
    const f = files.find((x) => /\.(pdf|csv|txt)$/i.test(x.name));
    if (!f) return toast('Sube el reporte de Broadsign en PDF ("Network Status Report") o en CSV.', 'warn');
    setBusy(0);
    try {
      const r = /\.pdf$/i.test(f.name)
        ? await readNetworkPdf(f, (p) => setBusy(p))
        : { ...parseNetworkCsv(await f.text(), (name) => guessClient(name.replace(/_/g, ' '), clients)?.code ?? ''), fileName: f.name, loadedAt: Date.now() };
      if (!r.players.length) throw new Error('El archivo no trae players.');
      const prev = report && report.fileName !== r.fileName ? report : previous;
      setPrevious(prev);
      setReport(r);
      setClient('');
      await saveReports(r, prev);
      toast(`${r.players.length.toLocaleString('es-CO')} players cargados.`, 'ok');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo leer el archivo.', 'error');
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
      .filter((p) => (!level || p.level === level) && (!t || `${p.name} ${p.id} ${p.ip} ${p.client} ${p.site} ${p.version}`.toUpperCase().includes(t)))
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
      for (const p of list) lines.push(`- ${p.name} · ${statusEs(p.status)} · sin reportar ${agoEs(p.lastMin)} · ID ${p.id}`);
      lines.push('');
    }
    await navigator.clipboard.writeText(lines.join('\n'));
    toast(`${crit.length} pantallas críticas copiadas.`, 'ok');
  };

  const downloadCsv = () => {
    const head = ['Cliente', 'País', 'Sitio', 'Player ID', 'Player Name', 'Estado', 'Nivel', 'Último reporte', 'Sin reportar', 'Próximo esperado', 'Versión', 'IP'];
    const esc = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const body = rows.map((p) => [p.client, p.country, p.site, p.id, p.name, statusEs(p.status), LEVEL_LABEL[p.level], p.lastPoll, agoEs(p.lastMin), p.nextPoll, p.version, p.ip].map(esc).join(';'));
    const blob = new Blob(['\uFEFF' + [head.join(';'), ...body].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `estado_red_${client || country || 'todos'}.csv`.replace(/[\\/:*?"<>|]+/g, '_');
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const clear = async () => {
    setReport(undefined);
    setPrevious(undefined);
    try {
      indexedDB.deleteDatabase('bqc-network');
    } catch {
      /* nada */
    }
  };

  const maxCrit = Math.max(1, ...clientStats.slice(0, 12).map((c) => c.crit + c.alert));

  return (
    <div className="space-y-4">
      <DropZone
        compact={!!report}
        accept=".pdf,.csv,.txt,application/pdf,text/csv"
        title={report ? 'Actualizar con un reporte nuevo (PDF o CSV)' : 'Sube el reporte de estado de la red de Broadsign'}
        subtitle='"Network Status Report" en PDF, o el CSV. Se lee en este equipo: no se sube a ningún lado. Al subir uno nuevo se compara con el anterior.'
        onFiles={(f) => void load(f)}
      />
      {busy !== null && (
        <Card>
          <ProgressBar value={busy * 100} label={`Leyendo el reporte… ${Math.round(busy * 100)}%`} />
        </Card>
      )}

      {!report ? (
        busy === null && (
          <Card>
            <Empty
              icon={<Activity className="h-10 w-10" />}
              title="Sin reporte"
              text="Sube el PDF o CSV del estado de la red. Verás cuántas pantallas están en línea por cliente, cuáles llevan días sin reportar y qué cambió desde el reporte anterior."
            />
          </Card>
        )
      ) : (
        <>
          <Card
            title={report.fileName}
            icon={<Activity className="h-4 w-4 text-accent" />}
            actions={
              <div className="flex flex-wrap gap-2">
                <button className="btn-ghost" onClick={() => void copyCritical()} title="Copia la lista de pantallas críticas agrupada por cliente, para enviarla a soporte">
                  <Copy className="h-4 w-4" /> Copiar críticos
                </button>
                <button className="btn-ghost" onClick={downloadCsv} title="Descarga la tabla con el filtro actual (se abre en Excel)">
                  <Download className="h-4 w-4" /> Descargar tabla
                </button>
                <button className="btn-ghost" onClick={() => void clear()} title="Quitar el reporte de este equipo">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            }
          >
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              {report.generatedOn && <span className="chip">Generado {report.generatedOn}</span>}
              {report.summary && <span className="chip">Salud de la red según Broadsign: {report.summary.health} %</span>}
              {previous && <span className="chip">Comparado con: {previous.fileName}</span>}
              <span className="ml-auto flex items-center gap-2">
                Alerta desde
                <input type="number" min={0} step={1} className="input w-16 py-1" value={th.alertHours} onChange={(e) => setTh({ ...th, alertHours: Math.max(0, +e.target.value || 0) })} />
                h sin reportar · Crítico desde
                <input type="number" min={1} step={1} className="input w-16 py-1" value={th.criticalDays} onChange={(e) => setTh({ ...th, criticalDays: Math.max(1, +e.target.value || 1) })} />
                días
              </span>
            </div>
            {countries.length > 1 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {[['', all.length] as [string, number], ...countries].map(([c, n]) => (
                  <button
                    key={c || 'all'}
                    onClick={() => {
                      setCountry(c);
                      setClient('');
                    }}
                    className={`rounded-full border px-3 py-1 text-xs transition ${country === c ? 'border-accent/60 bg-accent/15 text-cyan-200' : 'border-white/10 text-slate-400 hover:text-slate-200'}`}
                  >
                    {c || 'Todos los países'} <span className="opacity-60">{n.toLocaleString('es-CO')}</span>
                  </button>
                ))}
              </div>
            )}
          </Card>

          <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
            {/* Clientes */}
            <Card className="lg:sticky lg:top-36 lg:max-h-[calc(100vh-10rem)] lg:overflow-hidden" title={`Clientes (${clientStats.length})`}>
              <input className="input mb-2 py-1.5" placeholder="Buscar cliente" value={clientQ} onChange={(e) => setClientQ(e.target.value)} />
              <div className="scroll-thin max-h-80 space-y-0.5 overflow-y-auto lg:max-h-[calc(100vh-17rem)]">
                <ClientBtn active={!client} onClick={() => setClient('')} name="Todos los clientes" total={byCountry.length} online={byCountry.filter(isOnline).length} crit={0} alert={0} />
                {clientStats
                  .filter((c) => !clientQ || c.name.toUpperCase().includes(clientQ.toUpperCase()))
                  .map((c) => (
                    <ClientBtn key={c.name} active={client === c.name} onClick={() => setClient(client === c.name ? '' : c.name)} {...c} />
                  ))}
              </div>
            </Card>

            <div className="min-w-0 space-y-4">
              {/* Tarjetas */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
                <Stat label="Pantallas" value={stats.total} />
                <Stat label="Clientes" value={stats.clients.size} />
                <Stat
                  label="En línea"
                  value={`${pct(stats.online, stats.total)} %`}
                  color={pct(stats.online, stats.total) >= 90 ? '#10B981' : pct(stats.online, stats.total) >= 75 ? '#F59E0B' : '#EF4444'}
                />
                <Stat label="Online" value={stats.online} />
                <Stat label="Missing in Action" value={stats.mia} />
                <Stat label="Offline" value={stats.offline} />
                <Stat label="Crítico" value={stats.crit} color={LEVEL_COLOR.critico} onClick={() => setLevel(level === 'critico' ? '' : 'critico')} active={level === 'critico'} />
                <Stat label="Alerta" value={stats.alert} color={LEVEL_COLOR.alerta} onClick={() => setLevel(level === 'alerta' ? '' : 'alerta')} active={level === 'alerta'} />
              </div>

              {changes && (
                <Card title="Desde el reporte anterior">
                  <div className="grid gap-3 md:grid-cols-2">
                    <ChangeList icon={<ArrowDownRight className="h-4 w-4 text-red-400" />} title={`Se desconectaron (${changes.fell.length})`} list={changes.fell} empty="Ninguna pantalla se cayó." />
                    <ChangeList
                      icon={<ArrowUpRight className="h-4 w-4 text-emerald-400" />}
                      title={`Volvieron a estar en línea (${changes.back.length})`}
                      list={changes.back}
                      empty="Ninguna volvió."
                    />
                  </div>
                  {(changes.added > 0 || changes.gone > 0) && (
                    <p className="mt-2 text-xs text-slate-400">
                      {changes.added > 0 && `${changes.added} players nuevos en el reporte. `}
                      {changes.gone > 0 && `${changes.gone} players ya no aparecen.`}
                    </p>
                  )}
                </Card>
              )}

              <div className="grid gap-4 xl:grid-cols-2">
                {!client && (
                  <Card title="Clientes con más pantallas en problema">
                    <div className="space-y-1.5">
                      {clientStats
                        .filter((c) => c.crit + c.alert > 0)
                        .slice(0, 12)
                        .map((c) => (
                          <button key={c.name} onClick={() => setClient(c.name)} className="flex w-full items-center gap-2 text-left text-xs hover:text-cyan-200">
                            <span className="w-36 truncate text-slate-300" title={c.name}>
                              {c.name}
                            </span>
                            <span className="flex h-3 flex-1 overflow-hidden rounded bg-white/[0.04]">
                              <span style={{ width: `${(c.crit / maxCrit) * 100}%`, background: LEVEL_COLOR.critico }} />
                              <span style={{ width: `${(c.alert / maxCrit) * 100}%`, background: LEVEL_COLOR.alerta }} />
                            </span>
                            <span className="w-20 text-right font-mono text-slate-400">
                              <span className="text-red-300">{c.crit}</span> · <span className="text-amber-300">{c.alert}</span>
                            </span>
                          </button>
                        ))}
                      <p className="pt-1 text-[11px] text-slate-500">
                        <span className="text-red-300">■</span> crítico · <span className="text-amber-300">■</span> alerta. Clic para ver el cliente.
                      </p>
                    </div>
                  </Card>
                )}
                <Card title="Versión del player">
                  <div className="space-y-1.5">
                    {versions.map(([v, n]) => (
                      <div key={v} className="flex items-center gap-2 text-xs">
                        <button className="w-28 truncate text-left font-mono text-slate-300 hover:text-cyan-200" onClick={() => setQ(v)} title="Filtrar por esta versión">
                          {v}
                        </button>
                        <span className="h-3 flex-1 overflow-hidden rounded bg-white/[0.04]">
                          <span className="block h-full bg-accent/70" style={{ width: `${(n / versions[0][1]) * 100}%` }} />
                        </span>
                        <span className="w-12 text-right font-mono text-slate-400">{n}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              </div>

              {/* Tabla */}
              <Card
                title={`${client || 'Todos los clientes'}: ${rows.length.toLocaleString('es-CO')} players`}
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    {(['', 'critico', 'alerta', 'habitual'] as const).map((l) => (
                      <button
                        key={l || 'all'}
                        onClick={() => setLevel(l)}
                        className={`rounded-full border px-2.5 py-0.5 text-xs ${level === l ? 'border-accent/60 bg-accent/15 text-cyan-200' : 'border-white/10 text-slate-400'}`}
                      >
                        {l ? LEVEL_LABEL[l] : 'Todos'}
                      </button>
                    ))}
                    <span className="relative">
                      <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                      <input className="input w-56 py-1 pl-7" placeholder="Buscar player, ID, IP, versión" value={q} onChange={(e) => setQ(e.target.value)} />
                    </span>
                  </div>
                }
              >
                <div className="scroll-thin overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-[11px] uppercase tracking-wider text-slate-500">
                      <tr className="border-b border-white/[0.06]">
                        <th className="py-2 pr-3">Cliente</th>
                        <th className="py-2 pr-3">Player ID</th>
                        <th className="py-2 pr-3">Player Name</th>
                        <th className="py-2 pr-3">Estado</th>
                        <th className="py-2 pr-3">Nivel</th>
                        <th className="py-2 pr-3">Último reporte</th>
                        <th className="py-2 pr-3">Próximo esperado</th>
                        <th className="py-2">Versión</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice(0, limit).map((p) => (
                        <tr key={p.id} className="border-b border-white/[0.04] align-top hover:bg-white/[0.02]">
                          <td className="py-1.5 pr-3 text-slate-300">
                            {p.client}
                            {p.site && p.site.toUpperCase() !== p.client.toUpperCase() && <div className="text-[10px] text-slate-500">{p.site}</div>}
                          </td>
                          <td className="py-1.5 pr-3 font-mono text-slate-400">{p.id}</td>
                          <td className="max-w-[420px] py-1.5 pr-3 text-slate-200">
                            {p.name}
                            {p.ip && <div className="font-mono text-[10px] text-slate-500">{p.ip}</div>}
                          </td>
                          <td className="whitespace-nowrap py-1.5 pr-3 text-slate-300">{statusEs(p.status)}</td>
                          <td className="py-1.5 pr-3">
                            <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${LEVEL_STYLE[p.level]}`}>{LEVEL_LABEL[p.level]}</span>
                          </td>
                          <td className="whitespace-nowrap py-1.5 pr-3 text-slate-300" title={p.lastPoll}>
                            {p.lastMin == null ? 'Nunca' : `hace ${agoEs(p.lastMin)}`}
                          </td>
                          <td className="whitespace-nowrap py-1.5 pr-3 text-slate-400" title={p.nextPoll}>
                            {nextEs(p.nextPoll)}
                          </td>
                          <td className="py-1.5 font-mono text-slate-400">{p.version}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {rows.length > limit && (
                  <button className="btn-ghost mt-3 w-full" onClick={() => setLimit(limit + 500)}>
                    Ver más ({(rows.length - limit).toLocaleString('es-CO')} restantes)
                  </button>
                )}
              </Card>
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

function nextEs(t: string): string {
  if (!t) return '—';
  const m = t.match(/^(.*) (ago|from now)$/);
  if (!m) return t;
  const parts = m[1]
    .replace(/(\d+) days?/, '$1 d')
    .replace(/(\d+) hours?/, '$1 h')
    .replace(/(\d+) minutes?/, '$1 min')
    .replace(/(\d+) seconds?/, '$1 s')
    .replace(/,| and/g, '');
  return m[2] === 'ago' ? `vencido hace ${parts}` : `en ${parts}`;
}

function Stat({ label, value, color, onClick, active }: { label: string; value: number | string; color?: string; onClick?: () => void; active?: boolean }) {
  const C = onClick ? 'button' : 'div';
  return (
    <C onClick={onClick} className={`glass border-t-2 px-3 py-2.5 text-left ${active ? 'ring-1 ring-accent/60' : ''}`} style={{ borderTopColor: color ?? 'rgba(6,182,212,.5)' }}>
      <div className="text-[10px] uppercase tracking-wider text-slate-400">{label}</div>
      <div className="mt-0.5 text-xl font-semibold" style={{ color: color ?? '#E2E8F0' }}>
        {typeof value === 'number' ? value.toLocaleString('es-CO') : value}
      </div>
    </C>
  );
}

function ClientBtn({ name, total, online, crit, alert, active, onClick }: { name: string; total: number; online: number; crit: number; alert: number; active: boolean; onClick: () => void }) {
  const p = pct(online, total);
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${active ? 'bg-accent/15 text-cyan-100' : 'text-slate-300 hover:bg-white/[0.04]'}`}
    >
      <span className="min-w-0 flex-1 truncate" title={name}>
        {name}
      </span>
      {crit > 0 && <span className="rounded bg-bad/20 px-1 font-mono text-[10px] text-red-300">{crit}</span>}
      {alert > 0 && <span className="rounded bg-warn/15 px-1 font-mono text-[10px] text-amber-300">{alert}</span>}
      <span className={`w-11 text-right font-mono text-[10px] ${p >= 90 ? 'text-emerald-300' : p >= 75 ? 'text-amber-300' : 'text-red-300'}`} title={`${online} de ${total} en línea`}>
        {p}%
      </span>
      <span className="w-9 text-right font-mono text-[10px] text-slate-500">{total}</span>
    </button>
  );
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
