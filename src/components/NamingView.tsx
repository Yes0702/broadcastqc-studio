import { useEffect, useMemo, useState } from 'react';
import { Archive, Copy, FileSignature, Loader2, Trash2, Wand2, Lightbulb, Download, ScanSearch } from 'lucide-react';
import type { Preset, QCIssue } from '../types';
import { BUILT_IN_PRESETS } from '../presets/presets';
import { buildName, cleanText, dateCode, findScreenInText, formatDateEs, markingText, matchFormats, namedFormats, norm, splitExt, withinTolerance, type Client } from '../core/naming';
import { readMediaInfo, isImageName, isVideoName, type MediaInfo } from '../core/mediaInfo';
import { checkDelivery } from '../core/deliveryRules';
import { convertForClientFps, stripAudio } from '../core/convert';
import { buildZip } from '../core/imageBatch';
import { downloadBlob, formatBytes, uid } from '../core/format';
import { addFiles as addToQC, learnFromDelivery, runQCAll, setTab, toast, useStore } from '../store';
import { ClientPicker } from './ClientPicker';
import { DropZone } from './DropZone';
import { Card, Empty, Field, ProgressBar, StatusIcon, Toggle } from './ui';
import { prepareOutput, validationText, type OutputResult, type ValidationEntry } from '../core/deliveryExport';
import { STATUS_LABEL } from '../core/report';
import { statusFromIssues } from '../core/qcRules';

interface Row {
  id: string;
  file: File;
  info?: MediaInfo;
  loading: boolean;
  screen: string;
  /** Medida que se marcará en el nombre. */
  markW?: number;
  markH?: number;
  /** El usuario editó la marcación a mano. */
  manualMark?: boolean;
  fixed?: { blob: Blob; fps: number; audio: boolean };
  fixing?: { p: number; label: string };
  /** Resultado de la última descarga (medida verificada del archivo final). */
  out?: OutputResult;
}

/** Perfil de QC de una pieza: su medida marcada, los fps del cliente y sin audio obligatorio. */
function deliveryPreset(client: Client, w: number, h: number, fps: number | undefined): Preset {
  const base = BUILT_IN_PRESETS.find((p) => p.id === 'signage-light') ?? BUILT_IN_PRESETS[0];
  const f = client.requiredFps ?? (fps ? Math.round(fps) : 30);
  return {
    ...base,
    id: `entrega-${client.code}-${w}x${h}`,
    name: `${client.code} ${w}×${h}`,
    description: `Medida marcada ${w}×${h} · ${f} fps${client.requiredFps ? ' (obligatorio del cliente)' : ''} · sin audio obligatorio`,
    builtIn: false,
    width: w,
    height: h,
    fps: f,
    rateControl: 'vbr',
    videoBitrateKbps: Math.round(Math.min(12000, Math.max(1500, (w * h * f * 0.07) / 1000))),
    audioRequired: false,
    allowStaticFrames: true,
    allowedDurations: client.durations,
  };
}

const toInputDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Pantalla y marcación sugeridas para un archivo según lo aprendido del cliente. */
function suggest(client: Client | undefined, allFormats: Client['formats'], file: File, info: MediaInfo, tol: number) {
  const own = client?.formats ?? [];
  const byName = findScreenInText(splitExt(file.name).base, own) ?? findScreenInText(splitExt(file.name).base, allFormats);
  if (byName && withinTolerance(info.width, info.height, byName.width, byName.height, tol)) return { screen: byName.name, w: byName.width, h: byName.height };
  // Medida registrada más cercana (con o sin nombre de pantalla).
  const byDims = matchFormats(own, info.width, info.height, tol);
  const namedDims = namedFormats(byDims);
  if (namedDims.length === 1 && namedDims.length === byDims.length) return { screen: namedDims[0].name, w: namedDims[0].width, h: namedDims[0].height };
  if (byDims.length) return { screen: '', w: byDims[0].width, h: byDims[0].height };
  return { screen: byName?.name ?? '', w: info.width, h: info.height };
}

export function NamingView() {
  const clients = useStore((s) => s.clients);
  const tol = useStore((s) => s.tolerancePx);
  const [clientId, setClientId] = useState<string>();
  const [date, setDate] = useState(toInputDate(new Date()));
  const [campaign, setCampaign] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [zipPct, setZipPct] = useState<number | null>(null);
  const [adjust, setAdjust] = useState(true);
  /** Por defecto los videos salen sin audio: casi ninguna pantalla tiene sonido. */
  const [withAudio, setWithAudio] = useState(false);
  const [sending, setSending] = useState(false);

  const client = clients.find((c) => c.id === clientId);
  const allFormats = useMemo(() => clients.flatMap((c) => c.formats), [clients]);
  const dateObj = useMemo(() => {
    const [y, m, d] = date.split('-').map(Number);
    return y ? new Date(y, m - 1, d) : new Date();
  }, [date]);

  // Al elegir cliente, proponer su última campaña.
  useEffect(() => {
    if (client && !campaign && client.campaigns[0]) setCampaign(client.campaigns[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  // Re-sugerir pantallas cuando cambia el cliente.
  useEffect(() => {
    setRows((prev) =>
      prev.map((r) => {
        if (!r.info || r.manualMark) return r;
        const s = suggest(client, allFormats, r.file, r.info, tol);
        return { ...r, screen: s.screen, markW: s.w, markH: s.h };
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, tol]);

  const patch = (id: string, p: Partial<Row>) => setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...p, out: 'out' in p ? p.out : undefined } : r)));

  const addFiles = async (files: File[]) => {
    const ok = files.filter((f) => isImageName(f.name, f.type) || isVideoName(f.name, f.type));
    if (ok.length < files.length) toast(`${files.length - ok.length} archivo(s) ignorado(s): no son imagen ni video.`, 'warn');
    const newRows: Row[] = ok.map((file) => ({ id: uid(), file, loading: true, screen: '' }));
    setRows((prev) => [...prev, ...newRows]);
    for (const r of newRows) {
      try {
        const info = await readMediaInfo(r.file);
        const s = suggest(client, allFormats, r.file, info, tol);
        patch(r.id, { info, loading: false, screen: s.screen, markW: s.w, markH: s.h });
      } catch (err) {
        patch(r.id, { loading: false, info: { kind: 'image', width: 0, height: 0, error: err instanceof Error ? err.message : String(err) } });
      }
    }
  };

  const finalName = (r: Row): string | undefined => {
    if (!client || !r.info || !r.markW || !r.markH) return undefined;
    const ext = r.fixed ? 'mp4' : splitExt(r.file.name).ext;
    return buildName({ date: dateObj, clientCode: client.code, description: campaign, screen: r.screen, marking: markingText(r.markW, r.markH, client.useHHVV, 0), ext });
  };

  const rowIssues = (r: Row): QCIssue[] => {
    const name = finalName(r);
    if (!name || !r.info) return [];
    const info = r.fixed ? { ...r.info, fps: r.fixed.fps } : r.info;
    const res = checkDelivery(name, info, clients, tol).issues.filter((i) => i.title !== 'Nombre sugerido' && i.title !== 'Fecha de la pieza');
    if (!campaign.trim()) res.unshift({ id: `nc-${r.id}`, severity: 'critical', category: 'nomenclatura', title: 'Falta la descripción', detail: 'Escribe la descripción de la campaña o pieza.' });
    if (!r.screen.trim() && client && namedFormats(client.formats).length) {
      const cands = matchFormats(namedFormats(client.formats), r.info.width, r.info.height, tol).map((f) => f.name);
      res.unshift({
        id: `ns-${r.id}`,
        severity: 'warning',
        category: 'nomenclatura',
        title: 'Falta la pantalla',
        detail: cands.length > 1 ? `La medida sirve para ${cands.join(' o ')}. Escribe cuál es.` : cands.length ? `Probablemente ${cands[0]}.` : `Ninguna pantalla registrada de ${client.code} mide ${r.info.width}×${r.info.height}. Escribe el nombre si aplica.`,
      });
    }
    if (r.info.error) res.push({ id: `er-${r.id}`, severity: 'warning', category: 'tecnico', title: 'Lectura parcial', detail: r.info.error });
    return res;
  };

  const ready = rows.filter((r) => finalName(r));
  const folderName = client ? `${dateCode(dateObj)}_${client.code}_${cleanText(campaign) || 'SIN DESCRIPCION'}` : '';
  const blocking = rows.some((r) => rowIssues(r).some((i) => i.severity === 'critical'));

  const registerLearning = () => {
    if (!client) return;
    learnFromDelivery(
      client.code,
      campaign,
      rows.filter((r) => r.markW && r.markH).map((r) => ({ name: r.screen, width: r.markW!, height: r.markH! })),
    );
  };

  const prepare = async (r: Row, name: string) => {
    const blob: Blob = r.fixed?.blob ?? r.file;
    const marked = r.markW && r.markH ? { width: r.markW, height: r.markH } : undefined;
    let out = await prepareOutput(blob, name, r.info!, marked, tol, adjust);
    const hasAudio = r.fixed ? r.fixed.audio : r.info?.probe ? !!r.info.probe.audio : true;
    if (r.info?.kind === 'video' && !withAudio && hasAudio) {
      patch(r.id, { fixing: { p: 0.5, label: 'Quitando el audio…' } });
      try {
        out = { ...out, blob: await stripAudio(out.blob, name), note: `${out.note} Sin audio.` };
      } finally {
        patch(r.id, { fixing: undefined });
      }
    } else if (r.info?.kind === 'video') {
      out = { ...out, note: `${out.note} ${withAudio ? (hasAudio ? 'Con audio.' : 'El video no trae audio.') : 'Sin audio.'}` };
    }
    patch(r.id, { out });
    return out;
  };

  const downloadOne = async (r: Row) => {
    const name = finalName(r);
    if (!name) return;
    try {
      const out = await prepare(r, name);
      downloadBlob(out.blob, name);
      registerLearning();
      toast(out.note, out.exact ? 'ok' : 'warn');
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const downloadZip = async () => {
    if (!client || !ready.length) return;
    setZipPct(0);
    try {
      const names = new Set<string>();
      const files: { name: string; blob: Blob }[] = [];
      const entries: ValidationEntry[] = [];
      for (const r of ready) {
        let n = finalName(r)!;
        while (names.has(n)) n = n.replace(/(\.[^.]+)$/, ' B$1');
        names.add(n);
        const out = await prepare(r, n);
        files.push({ name: `${folderName}/${n}`, blob: out.blob });
        const issues = rowIssues(r);
        entries.push({
          original: r.file.name,
          final: n,
          status: STATUS_LABEL[statusFromIssues(issues)],
          marked: { width: r.markW!, height: r.markH! },
          realW: r.info!.width,
          realH: r.info!.height,
          fps: r.info!.kind === 'video' ? (r.fixed?.fps ?? r.info!.fps) : undefined,
          out,
          problems: issues.filter((i) => i.severity !== 'info').map((i) => `${i.title}: ${i.detail}`),
        });
      }
      files.push({ name: `${folderName}/VALIDACION.txt`, blob: new Blob([validationText(folderName, entries, tol)], { type: 'text/plain;charset=utf-8' }) });
      const zip = await buildZip(files, setZipPct);
      downloadBlob(zip, `${folderName}.zip`);
      registerLearning();
      toast(blocking ? 'ZIP descargado, pero hay piezas con errores críticos: revísalas antes de enviar.' : 'ZIP listo con VALIDACION.txt. Lo aprendido de este cliente quedó guardado.', blocking ? 'warn' : 'ok');
    } catch (err) {
      toast(`No se pudo crear el ZIP: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setZipPct(null);
    }
  };

  /** Renombra todas las piezas (con ajuste y sin audio si así está marcado) y las pasa a Control de calidad. */
  const sendToQC = async () => {
    if (!client || !ready.length) return;
    setSending(true);
    try {
      const files: File[] = [];
      const presets: Preset[] = [];
      const names = new Set<string>();
      for (const r of ready) {
        let n = finalName(r)!;
        while (names.has(n)) n = n.replace(/(\.[^.]+)$/, ' B$1');
        names.add(n);
        const out = await prepare(r, n);
        files.push(new File([out.blob], n, { type: out.blob.type || r.file.type }));
        presets.push(deliveryPreset(client, r.markW!, r.markH!, r.fixed?.fps ?? r.info?.fps));
      }
      await addToQC(files, (_f, i) => ({ preset: presets[i] }));
      registerLearning();
      setTab('qc');
      toast(`${files.length} pieza(s) renombradas y en Control de calidad. Cada una se revisa contra su medida marcada${client.requiredFps ? ` y ${client.requiredFps} fps` : ''}.`, 'ok');
      void runQCAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSending(false);
    }
  };

  const fixFps = async (r: Row) => {
    if (!client?.requiredFps || !r.info) return;
    patch(r.id, { fixing: { p: 0, label: 'Preparando…' } });
    try {
      const out = await convertForClientFps(r.file, r.info.probe, { width: r.info.width, height: r.info.height }, client.requiredFps, (p, label) => patch(r.id, { fixing: { p, label } }), withAudio);
      URL.revokeObjectURL(out.url);
      patch(r.id, { fixed: { blob: out.blob, fps: client.requiredFps, audio: withAudio && !!r.info.probe?.audio }, fixing: undefined });
      toast(`Video convertido a ${client.requiredFps} fps.`, 'ok');
    } catch (err) {
      patch(r.id, { fixing: undefined });
      toast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const screensForSelect = namedFormats(client?.formats ?? []);

  return (
    <div className="grid gap-4 lg:grid-cols-[380px_minmax(0,1fr)]">
      <div className="space-y-4">
        <Card className="relative z-20" title="Datos de la entrega" icon={<FileSignature className="h-4 w-4 text-accent" />}>
          <div className="space-y-4">
            <Field label="Cliente">
              <ClientPicker value={clientId} onChange={setClientId} />
            </Field>
            <Field label={`Fecha · ${dateCode(dateObj)} (${formatDateEs(dateObj)})`} hint="Se arma sola: AA año, MM mes, DD día.">
              <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Descripción de la campaña o pieza">
              <input className="input uppercase" list="campaigns" placeholder="20% CON ADDI SOLO HOY" value={campaign} onChange={(e) => setCampaign(e.target.value)} />
              <datalist id="campaigns">
                {client?.campaigns.map((c) => <option key={c} value={c} />)}
              </datalist>
            </Field>
            {client && (
              <div className="rounded-xl border border-white/5 bg-ink-950/40 p-3 text-[11px] text-slate-400">
                <p className="mb-1 flex items-center gap-1.5 font-semibold text-slate-300">
                  <Lightbulb className="h-3.5 w-3.5 text-warn" /> Lo que sé de {client.code}
                </p>
                <p>
                  {client.formats.length ? `Medidas: ${[...new Set(client.formats.map((f) => (client.useHHVV && f.width === 1920 && f.height === 1080 ? 'HH' : client.useHHVV && f.width === 1080 && f.height === 1920 ? 'VV' : `${f.width}×${f.height}`)))].join(', ')}` : 'Sin medidas registradas'}
                  {namedFormats(client.formats).length ? ` · ${namedFormats(client.formats).length} pantalla(s) con nombre` : ''} · {client.campaigns.length} campaña(s) previas
                  {client.requiredFps ? ` · videos a ${client.requiredFps} fps obligatorio` : ''}
                  {client.useHHVV ? ' · usa (HH)/(VV)' : ''}
                </p>
                {client.notes && <p className="mt-1 italic">{client.notes}</p>}
              </div>
            )}
            {client && (
              <div className="rounded-xl border border-accent/20 bg-accent/5 p-3">
                <p className="label !mb-1">Vista previa del nombre</p>
                <p className="break-all font-mono text-[12px] text-cyan-200">
                  {buildName({
                    date: dateObj,
                    clientCode: client.code,
                    description: campaign || 'DESCRIPCIÓN',
                    screen: namedFormats(client.formats).length ? 'PANTALLA' : undefined,
                    marking: client.formats[0] ? markingText(client.formats[0].width, client.formats[0].height, client.useHHVV, 0) : '1920x1080',
                    ext: 'jpg',
                  })}
                </p>
              </div>
            )}
          </div>
        </Card>
      </div>

      <div className="min-w-0 space-y-4">
        <DropZone onFiles={(f) => void addFiles(f)} accept="image/*,video/*,.mov,.mkv" title="Arrastra las piezas que vas a enviar" subtitle="Se leen las medidas reales y los fps; se propone pantalla y nombre." compact={rows.length > 0} />
        <Card
          title={`Piezas (${rows.length})`}
          icon={<Archive className="h-4 w-4 text-accent" />}
          actions={
            <div className="flex flex-wrap gap-2">
              {rows.length > 0 && (
                <button type="button" className="btn-ghost !px-2 !py-1.5" onClick={() => setRows([])} title="Vaciar">
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                className="btn-ghost !py-1.5 text-xs"
                disabled={!ready.length}
                onClick={async () => {
                  await navigator.clipboard.writeText(ready.map((r) => finalName(r)).join('\n')).catch(() => undefined);
                  registerLearning();
                  toast('Nombres copiados.', 'ok');
                }}
              >
                <Copy className="h-3.5 w-3.5" /> Copiar nombres
              </button>
              <button type="button" className="btn-ghost !py-1.5 text-xs" disabled={!ready.length || zipPct !== null || sending} onClick={() => void downloadZip()}>
                <Archive className="h-3.5 w-3.5" /> Descargar ZIP
              </button>
              <button type="button" className="btn-primary !py-1.5 text-xs" disabled={!ready.length || zipPct !== null || sending} onClick={() => void sendToQC()} title="Renombra todas las piezas y las analiza en Control de calidad">
                {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanSearch className="h-3.5 w-3.5" />} Renombrar y pasar a Calidad
              </button>
            </div>
          }
        >
          {zipPct !== null && <ProgressBar value={zipPct / 100} label={`Empaquetando… ${zipPct.toFixed(0)}%`} />}
          {rows.length > 0 && (
            <div className="mb-2 space-y-1">
              {rows.some((r) => r.info?.kind === 'video') && (
                <Toggle
                  checked={withAudio}
                  onChange={(v) => {
                    setWithAudio(v);
                    const hadFixed = rows.some((r) => r.fixed);
                    setRows((p) => p.map((r) => ({ ...r, out: undefined, fixed: undefined })));
                    if (hadFixed) toast('Cambió el audio: vuelve a pasar los videos a los fps del cliente.', 'warn');
                  }}
                  label={withAudio ? 'Exportar videos con audio · encendido: salen con su audio' : 'Exportar videos con audio · apagado: salen sin audio (por defecto)'}
                />
              )}
              <Toggle checked={adjust} onChange={(v) => { setAdjust(v); setRows((p) => p.map((r) => ({ ...r, out: undefined }))); }} label={`Ajustar las imágenes a la medida marcada al descargar (±${tol} px)`} />
            </div>
          )}
          {!client && rows.length > 0 && <p className="mb-2 rounded-lg border border-warn/30 bg-warn/10 p-2 text-xs text-amber-200">Elige el cliente para armar los nombres.</p>}
          {rows.length ? (
            <div className="space-y-2">
              {rows.map((r) => {
                const issues = rowIssues(r);
                const status = r.loading ? 'analyzing' : statusFromIssues(issues);
                const name = finalName(r);
                const candidates = r.info ? matchFormats(screensForSelect, r.info.width, r.info.height, tol) : [];
                const needsFps = issues.some((i) => /fps$/.test(i.title) && i.fixable);
                return (
                  <div key={r.id} className="rounded-xl border border-white/[0.06] bg-ink-950/40 p-3">
                    <div className="flex gap-3">
                      <div className="h-14 w-20 shrink-0 overflow-hidden rounded-md bg-black">{r.info?.thumb && <img src={r.info.thumb} alt="" className="h-full w-full object-contain" />}</div>
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 text-[12px] text-slate-400">
                          <StatusIcon status={status} className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">Original: {r.file.name}</span>
                        </p>
                        <p className="font-mono text-[11px] text-slate-300">
                          {r.loading ? (
                            <span className="inline-flex items-center gap-1">
                              <Loader2 className="h-3 w-3 animate-spin" /> leyendo medidas…
                            </span>
                          ) : (
                            <>
                              Real {r.info?.width}×{r.info?.height}
                              {r.info?.kind === 'video' && ` · ${r.fixed ? r.fixed.fps : r.info.fps ?? '?'} fps`}
                              {r.info?.durationSec ? ` · ${r.info.durationSec.toFixed(1)} s` : ''} · {formatBytes(r.fixed?.blob.size ?? r.file.size)}
                              {r.fixed && <span className="text-emerald-300"> · corregido</span>}
                            </>
                          )}
                        </p>
                        {name && <p className="mt-1 break-all font-mono text-[12px] text-cyan-200">{name}</p>}
                      </div>
                      <button type="button" className="self-start p-1 text-slate-500 hover:text-red-300" onClick={() => setRows((p) => p.filter((x) => x.id !== r.id))} title="Quitar">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {!r.loading && r.info && (
                      <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_90px_90px_auto]">
                        <div>
                          <input
                            className="input !py-1.5 uppercase"
                            list={`screens-${r.id}`}
                            placeholder={candidates.length > 1 ? `¿${candidates.map((c) => c.name).join(' o ')}?` : 'Pantalla / ubicación (opcional)'}
                            value={r.screen}
                            onChange={(e) => {
                              const v = e.target.value;
                              const f = screensForSelect.find((x) => norm(x.name) === norm(v));
                              patch(r.id, f && r.info && withinTolerance(r.info.width, r.info.height, f.width, f.height, tol) ? { screen: v, markW: f.width, markH: f.height } : { screen: v });
                            }}
                          />
                          <datalist id={`screens-${r.id}`}>
                            {(candidates.length ? candidates : screensForSelect).map((f) => (
                              <option key={f.name} value={f.name}>{`${f.width}×${f.height}`}</option>
                            ))}
                          </datalist>
                        </div>
                        <input className="input !py-1.5 font-mono" type="number" title="Ancho marcado" value={r.markW ?? ''} onChange={(e) => patch(r.id, { markW: +e.target.value, manualMark: true })} />
                        <input className="input !py-1.5 font-mono" type="number" title="Alto marcado" value={r.markH ?? ''} onChange={(e) => patch(r.id, { markH: +e.target.value, manualMark: true })} />
                        <div className="flex gap-1">
                          {needsFps && (
                            <button type="button" className="btn-primary !py-1.5 text-xs" disabled={!!r.fixing} onClick={() => void fixFps(r)}>
                              <Wand2 className="h-3.5 w-3.5" /> Pasar a {client?.requiredFps} fps
                            </button>
                          )}
                          {name && (
                            <button type="button" className="btn-ghost !px-2 !py-1.5" title="Descargar esta pieza con el nombre y la medida marcada" onClick={() => void downloadOne(r)}>
                              <Download className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                    {r.fixing && (
                      <div className="mt-2">
                        <ProgressBar value={r.fixing.p} label={r.fixing.label} />
                      </div>
                    )}
                    {r.out && (
                      <p className={`mt-2 rounded-lg border px-2 py-1 font-mono text-[11px] ${r.out.exact ? 'border-ok/30 bg-ok/10 text-emerald-300' : 'border-warn/30 bg-warn/10 text-amber-200'}`}>
                        {r.out.exact ? '✔' : '✘'} Descargada en {r.out.outW}×{r.out.outH} · {r.out.note}
                      </p>
                    )}
                    {issues.length > 0 && (
                      <ul className="mt-2 space-y-0.5">
                        {issues.map((i) => (
                          <li key={i.id} className={`text-[11px] ${i.severity === 'critical' ? 'text-red-300' : i.severity === 'warning' ? 'text-amber-300' : 'text-slate-400'}`}>
                            • <strong>{i.title}:</strong> {i.detail}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <Empty
              icon={<FileSignature className="h-10 w-10" />}
              title="Sin piezas"
              text="Elige el cliente, revisa la fecha y la descripción, y arrastra los archivos. La app propone la pantalla según la medida, arma el nombre y valida los fps que exige el cliente."
            />
          )}
        </Card>
      </div>
    </div>
  );
}
