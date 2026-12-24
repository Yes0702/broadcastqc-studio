import { useEffect, useMemo, useRef, useState } from 'react';
import { expandInputs } from '../core/zipInput';
import { Archive, ChevronDown, ChevronUp, Copy, FileSignature, Loader2, Trash2, Wand2, Lightbulb, Download, ScanSearch } from 'lucide-react';
import type { QCIssue } from '../types';
import { autoPreset, deliveryPreset, fixBitrate } from '../core/autoPreset';
import { techQC, verifyFixed } from '../core/techQC';
import { friendlyReadError } from '../core/fileSnapshot';
import { AudioButton } from './AudioButton';
import { takeoverHint, useSiteRows } from './Destinations';
import { BarsAsk } from './BarsAsk';
import { removeImageBars } from '../core/imageBars';
import { blackBars, blackBarsIssues, lumaMap, takeoverIssues, type LumaMap } from '../core/takeoverCheck';
import { brandCheck, deliveryBrandIssues, deliverySuspects, readArtText, suspectText } from '../core/brandCheck';
import { FpsSelect, fpsChoiceIssue, ruleFps, targetFps } from './FpsSelect';
import { isHeavyForDevice } from '../core/device';
import { isTakeover, buildName, cleanDesc, dateCode, findScreenInText, formatDateEs, markingText, matchFormats, namedFormats, norm, requiredFpsFor, splitExt, withinTolerance, type Client } from '../core/naming';
import { readMediaInfo, type MediaInfo } from '../core/mediaInfo';
import { checkDelivery } from '../core/deliveryRules';
import { convertVideo, stripAudio } from '../core/convert';
import { buildZip } from '../core/imageBatch';
import { downloadBlob, formatBytes, uid } from '../core/format';
import { learnFromDelivery, toast, useStore } from '../store';
import { ClientPicker } from './ClientPicker';
import { DropZone } from './DropZone';
import { Card, Empty, Field, ProgressBar, StatusIcon, Toggle } from './ui';
import { prepareOutput, type OutputResult, type ValidationEntry } from '../core/deliveryExport';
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
  fixed?: { blob: Blob; fps: number; audio: boolean; width: number; height: number };
  /** Revisión técnica del arte (negros, congelados, códec, tasa de bits, exposición…). */
  tech?: QCIssue[];
  analyzing?: { p: number; label: string };
  techError?: string;
  /** Texto leído del arte (OCR), para la alerta de marca. */
  ocr?: string;
  /** Brillo por zonas (para la cuadrícula de los takeovers). */
  lum?: LumaMap;
  /** Franjas negras: quitarlas (el contenido se estira) o dejarlas. Sin elegir, se pregunta. */
  barsChoice?: 'remove' | 'keep';
  ocrError?: string;
  techPending?: boolean;
  /** Se revisó sin medir el audio (salía sin audio). */
  audioSkipped?: boolean;
  fixing?: { p: number; label: string };
  /** Resultado de la última descarga (medida verificada del archivo final). */
  out?: OutputResult;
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
  const audioRef = useRef(withAudio);
  audioRef.current = withAudio;
  const siteRows = useSiteRows();
  /** Fotogramas con que salen los videos corregidos (29.97 por defecto). */
  const [fpsChoice, setFpsChoice] = useState('auto');
  /** Alerta de otro cliente oculta (se vuelve a mostrar al cambiar de cliente). */
  const [brandHidden, setBrandHidden] = useState(false);
  const [fixingAll, setFixingAll] = useState(false);
  const thresholds = useStore((s) => s.thresholds);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const ocrQueue = useRef<Promise<unknown>>(Promise.resolve());

  const client = clients.find((c) => c.id === clientId);
  const allFormats = useMemo(() => clients.flatMap((c) => c.formats), [clients]);
  const dateObj = useMemo(() => {
    const [y, m, d] = date.split('-').map(Number);
    return y ? new Date(y, m - 1, d) : new Date();
  }, [date]);

  useEffect(() => setBrandHidden(false), [clientId]);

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

  /** Encola la revisión técnica de una pieza (una a la vez: el motor de video es uno solo). */
  const analyze = (id: string, file: File, info: MediaInfo, force = false, skipOcr = false) => {
    if (info.kind === 'video' && isHeavyForDevice(file.size) && !force) {
      patch(id, { techPending: true });
      return;
    }
    patch(id, { techPending: false, analyzing: { p: 0, label: 'En cola…' }, techError: undefined });
    queue.current = queue.current.then(async () => {
      try {
        const preset = autoPreset('', clients, { width: info.width, height: info.height, fps: info.fps });
        const skipAudio = info.kind === 'video' && !audioRef.current && !!info.probe?.audio;
        const res = await techQC(file, info.kind, preset, thresholds, (p, label) => patch(id, { analyzing: { p, label } }), info.probe, skipAudio);
        patch(id, { tech: res.issues, audioSkipped: skipAudio, analyzing: skipOcr ? undefined : { p: 0.97, label: 'Leyendo textos del arte…' } });
        if (!skipOcr) {
          // Los textos se leen aparte, mientras el motor revisa la pieza siguiente.
          ocrQueue.current = ocrQueue.current.then(async () => {
            try {
              const frames: Blob[] = [];
              const ocr = await readArtText(file, info.kind, info.durationSec, frames, res.ocrFrames);
              patch(id, { ocr, lum: await lumaMap(frames).catch(() => undefined), ocrError: undefined, analyzing: undefined });
            } catch (err) {
              patch(id, { ocrError: err instanceof Error ? err.message : String(err), analyzing: undefined });
            }
          });
        }
      } catch (err) {
        patch(id, { analyzing: undefined, techError: friendlyReadError(err instanceof Error ? err.message : String(err)) });
      }
    });
  };

  // Si cambian a "con audio", se mide el audio de los que se revisaron sin él (solo lo técnico, sin volver a leer textos).
  useEffect(() => {
    if (!withAudio) return;
    for (const r of rows) if (r.audioSkipped && r.info && !r.analyzing) {
      patch(r.id, { audioSkipped: false });
      analyze(r.id, r.file, r.info, true, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [withAudio]);

  const addFiles = async (files: File[]) => {
    const { items: got, messages } = await expandInputs(files, { image: true, video: true });
    for (const m of messages) toast(m.text, m.kind);
    const ok = got.map((x) => x.file);
    const newRows: Row[] = ok.map((file) => ({ id: uid(), file, loading: true, screen: '' }));
    setRows((prev) => [...prev, ...newRows]);
    for (const r of newRows) {
      try {
        const info = await readMediaInfo(r.file);
        const s = suggest(client, allFormats, r.file, info, tol);
        patch(r.id, { info, loading: false, screen: s.screen, markW: s.w, markH: s.h });
        analyze(r.id, r.file, info);
      } catch (err) {
        patch(r.id, { loading: false, info: { kind: 'image', width: 0, height: 0, error: err instanceof Error ? err.message : String(err) } });
      }
    }
  };

  const finalName = (r: Row): string | undefined => {
    if (!client || !r.info || !r.markW || !r.markH) return undefined;
    const ext = r.fixed ? 'mp4' : splitExt(r.file.name).ext;
    return buildName({ date: dateObj, clientCode: client.code, description: campaign, screen: r.screen, marking: isTakeover(`${campaign} ${r.screen ?? ''}`, r.markW, r.markH, tol, client.code) ? (r.markW >= r.markH ? 'HH' : 'VV') : markingText(r.markW, r.markH, client.useHHVV, 0), ext });
  };

  /** Otros clientes a los que apunta la entrega completa (texto leído en cualquier arte o medidas de otro cliente). */
  const suspects = useMemo(
    () => deliverySuspects(rows.map((r) => ({ ocr: r.ocr, width: r.info?.width, height: r.info?.height })), client, clients, tol),
    [rows, client, clients, tol],
  );

  const rowIssues = (r: Row): QCIssue[] => {
    const name = finalName(r);
    if (!name || !r.info) return [];
    const info = r.fixed ? { ...r.info, fps: r.fixed.fps, width: r.fixed.width, height: r.fixed.height } : r.info;
    const res = checkDelivery(name, info, clients, tol).issues.filter((i) => i.title !== 'Nombre sugerido' && i.title !== 'Fecha de la pieza' && !/^Debe ir a [\d.]+ fps/.test(i.title));
    // Sin descripción el nombre queda incompleto: basta con un solo aviso.
    if (!campaign.trim()) res.splice(0, res.length, ...res.filter((i) => i.title !== 'Nombre fuera de la nomenclatura'));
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
    if (!brandHidden) res.push(...deliveryBrandIssues(r.id, suspects, client));
    if (!r.barsChoice) res.push(...blackBarsIssues(r.id, `${name} ${r.screen} ${r.file.name} ${takeoverHint(client, siteRows, r.info.width, r.info.height, tol)}`, r.info.width, r.info.height, r.lum, r.info.kind));
    res.push(...takeoverIssues(r.id, `${name} ${r.screen} ${r.file.name} ${takeoverHint(client, siteRows, r.info.width, r.info.height, tol)}`, r.info.width, r.info.height, r.lum));
    // Revisión técnica: solo lo que no es informativo.
    // Sin audio en la descarga, los avisos de audio no aplican.
    res.push(...(r.tech ?? []).filter((i) => i.severity !== 'info' && (withAudio || i.category !== 'audio')));
    if (r.info.kind === 'video') res.push(...fpsChoiceIssue(r.id, r.fixed?.fps ?? r.info.fps, fpsChoice, ruleFps(fpsChoice, requiredFpsFor(client, name, r.info.width, r.info.height), isTakeover(name, r.info.width, r.info.height, tol, client?.code)), true));
    return res;
  };

  const ready = rows.filter((r) => finalName(r));
  const folderName = client ? `${dateCode(dateObj)}_${client.code}_${cleanDesc(campaign) || 'SIN DESCRIPCION'}` : '';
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
    let blob: Blob = r.fixed?.blob ?? r.file;
    if (r.info?.kind === 'image' && r.barsChoice === 'remove') blob = (await removeImageBars(blob, r.file.type)).blob;
    const marked = r.markW && r.markH ? { width: r.markW, height: r.markH } : undefined;
    let out = await prepareOutput(blob, name, r.fixed ? { ...r.info!, width: r.fixed.width, height: r.fixed.height } : r.info!, marked, tol, adjust);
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
        // Sueltos en el ZIP: al descomprimir queda una sola carpeta (la del nombre del ZIP) con los artes.
        files.push({ name: n, blob: out.blob });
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
      const zip = await buildZip(files, setZipPct);
      downloadBlob(zip, `${folderName}.zip`);
      registerLearning();
      toast(blocking ? 'ZIP descargado, pero hay piezas con errores críticos: revísalas antes de enviar.' : 'ZIP listo, solo con las piezas. Lo aprendido de este cliente quedó guardado.', blocking ? 'warn' : 'ok');
    } catch (err) {
      toast(`No se pudo crear el ZIP: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setZipPct(null);
    }
  };

  /** Franjas negras del arte (no en takeovers), para preguntar si se quitan. */
  const barsOf = (r: Row) => (r.info && blackBarsIssues(r.id, `${finalName(r) ?? ''} ${r.screen} ${r.file.name} ${takeoverHint(client, siteRows, r.info.width, r.info.height, tol)}`, r.info.width, r.info.height, r.lum, r.info.kind).length ? blackBars(r.lum, r.info.width, r.info.height) : undefined);
  const chooseBars = (r: Row, c: 'remove' | 'keep') => {
    const next = { ...r, barsChoice: c, fixed: undefined, out: undefined };
    setRows((p) => p.map((x) => (x.id === r.id ? { ...x, barsChoice: c, fixed: undefined, out: undefined } : x)));
    if (r.info?.kind === 'video' && (c === 'remove' || r.fixed) && r.markW && r.markH) void fixVideo(next);
  };
  /** Corrige el video: medida marcada, fps del cliente, H.264 8 bits y tasa de bits para pantallas; luego lo vuelve a revisar. */
  const fixVideo = async (r: Row) => {
    if (!client || !r.info || r.info.kind !== 'video' || !r.markW || !r.markH) return;
    const name = finalName(r) ?? r.file.name;
    const fps = ruleFps(fpsChoice, requiredFpsFor(client, name, r.markW, r.markH), isTakeover(name, r.markW, r.markH, tol, client.code));
    const preset = fixBitrate(deliveryPreset({ ...client, requiredFps: fps }, r.markW, r.markH, targetFps(fpsChoice, r.info.fps, fps), isTakeover(name, r.markW, r.markH, tol, client.code)), r.info.probe?.totalBitrateKbps, withAudio && !!r.info.probe?.audio);
    patch(r.id, { fixing: { p: 0, label: 'Preparando…' } });
    try {
      const out = await convertVideo(
        { file: r.file, probe: r.info.probe, options: { preset, rotation: 0, flipH: false, flipV: false, volumeDb: 0, audioMode: withAudio ? 'keep' : 'mute', removeBars: r.barsChoice === 'remove' }, speed: 'superfast' },
        (p, label) => patch(r.id, { fixing: { p, label } }),
      );
      URL.revokeObjectURL(out.url);
      patch(r.id, { fixed: { blob: out.blob, fps: preset.fps, audio: withAudio && !!r.info.probe?.audio, width: preset.width, height: preset.height }, fixing: undefined });
      toast(`Video corregido: ${preset.width}×${preset.height} · ${preset.fps} fps · ${preset.videoBitrateKbps} kbps.`, 'ok');
      // Verificación rápida: solo lo técnico (lo del contenido no cambia al recodificar).
      patch(r.id, { analyzing: { p: 0.5, label: 'Verificando la versión corregida…' } });
      try {
        patch(r.id, { tech: await verifyFixed(new File([out.blob], name.replace(/\.[^.]+$/, '.mp4'), { type: 'video/mp4' }), preset, thresholds, r.tech ?? []), analyzing: undefined });
      } catch (err) {
        patch(r.id, { analyzing: undefined, techError: friendlyReadError(err instanceof Error ? err.message : String(err)) });
      }
    } catch (err) {
      patch(r.id, { fixing: undefined });
      toast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  /** El video tiene algo que "Corregir video" arregla (fps, tasa de bits, medida…). */
  const needsFixRow = (r: Row) => r.info?.kind === 'video' && !r.fixed && !r.fixing && !!finalName(r) && rowIssues(r).some((i) => i.fixable && i.severity !== 'info');
  const toFix = rows.filter(needsFixRow);

  /** Corrige uno por uno todos los videos que lo necesitan. */
  const fixAll = async () => {
    setFixingAll(true);
    try {
      for (const r of toFix) await fixVideo(r);
    } finally {
      setFixingAll(false);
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
              <input className="input" placeholder="Ej.: Promo Navidad" value={campaign} onChange={(e) => setCampaign(e.target.value)} />
            </Field>
            {client && (
              <div className="rounded-xl border border-white/5 bg-ink-950/40 p-3 text-[11px] text-slate-400">
                <p className="mb-1 flex items-center gap-1.5 font-semibold text-slate-300">
                  <Lightbulb className="h-3.5 w-3.5 text-warn" /> Lo que sé de {client.code}
                </p>
                <p>
                  {client.formats.length ? `Medidas: ${[...new Set(client.formats.map((f) => (client.useHHVV && f.width === 1920 && f.height === 1080 ? 'HH' : client.useHHVV && f.width === 1080 && f.height === 1920 ? 'VV' : `${f.width}×${f.height}`)))].join(', ')}` : 'Sin medidas registradas'}
                  {namedFormats(client.formats).length ? ` · ${namedFormats(client.formats).length} pantalla(s) con nombre` : ''}
                  {client.requiredFps ? ` · ${client.fpsOnlyTakeover ? 'takeovers (2X1…8X1)' : 'videos'} a ${client.requiredFps} fps obligatorio` : ''}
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
        <DropZone onFiles={(f) => void addFiles(f)} accept="image/*,video/*,.mov,.mkv,.zip,application/zip,application/x-zip-compressed" title="Arrastra las piezas que vas a enviar" subtitle="Se leen las medidas reales y los fps; se propone pantalla y nombre." compact={rows.length > 0} />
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
              {(toFix.length > 0 || fixingAll) && (
                <button type="button" className="btn-ghost !py-1.5 text-xs" disabled={fixingAll || rows.some((r) => r.analyzing || r.fixing)} onClick={() => void fixAll()} title="Corrige uno por uno todos los videos con observaciones">
                  {fixingAll ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />} {fixingAll ? 'Corrigiendo…' : `Corregir todo (${toFix.length})`}
                </button>
              )}
              <button type="button" className="btn-primary !py-1.5 text-xs" disabled={!ready.length || zipPct !== null || rows.some((r) => r.analyzing || r.fixing)} onClick={() => void downloadZip()} title="Descarga todas las piezas renombradas, revisadas y corregidas">
                <Archive className="h-3.5 w-3.5" /> Descargar ZIP
              </button>
            </div>
          }
        >
          {zipPct !== null && <ProgressBar value={zipPct / 100} label={`Empaquetando… ${zipPct.toFixed(0)}%`} />}
          {client && suspects.length > 0 && brandHidden && (
            <button type="button" className="mb-3 flex w-full items-center justify-between rounded-xl border border-amber-400/30 bg-amber-400/5 px-3 py-2 text-left text-xs text-amber-200" onClick={() => setBrandHidden(false)}>
              <span>⚠ Alerta de otro cliente oculta ({suspects.map((s) => s.client.code).slice(0, 3).join(', ')})</span>
              <span className="flex items-center gap-1">Mostrar <ChevronDown className="h-4 w-4" /></span>
            </button>
          )}
          {client && suspects.length > 0 && !brandHidden && (
            <div className="mb-3 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-sm text-amber-100" role="alert">
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold">⚠ ¿Estas piezas son de otro cliente?</p>
                <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={() => setBrandHidden(true)} title="Ocultar la alerta en esta entrega" aria-label="Ocultar alerta">
                  Ocultar <ChevronUp className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-1 text-xs leading-relaxed">
                Elegiste <b>{client.code}</b>, pero la entrega apunta a {suspects.slice(0, 3).map(suspectText).join('; ')}.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {suspects.slice(0, 3).map((s) => (
                  <button key={s.client.id} type="button" className="btn-primary !py-1.5 text-xs" onClick={() => setClientId(s.client.id)}>
                    Cambiar a {s.client.code}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[10px] text-amber-200/70">Solo es una alerta: si el cliente es el correcto, ocúltala y descarga igual.</p>
            </div>
          )}
          {rows.length > 0 && (
            <div className="mb-2 space-y-1">
              {rows.some((r) => r.info?.kind === 'video') && (
                <AudioButton
                  on={withAudio}
                  count={rows.filter((r) => r.info?.kind === 'video').length}
                  onChange={(v) => {
                    setWithAudio(v);
                    const hadFixed = rows.some((r) => r.fixed);
                    setRows((p) => p.map((r) => ({ ...r, out: undefined, fixed: undefined })));
                    if (hadFixed) toast('Cambió el audio: vuelve a corregir los videos.', 'warn');
                  }}
                />
              )}
              {rows.some((r) => r.info?.kind === 'video') && (
                <FpsSelect
                  value={fpsChoice}
                  onChange={(v) => {
                    setFpsChoice(v);
                    // Los ya corregidos vuelven a su original: se revisa de nuevo para mostrar su estado real.
                    rows.filter((r) => r.fixed && r.info).forEach((r) => analyze(r.id, r.file, r.info!, true, true));
                    const hadFixed = rows.some((r) => r.fixed);
                    setRows((p) => p.map((r) => ({ ...r, out: undefined, fixed: undefined })));
                    if (hadFixed) toast('Cambiaron los fotogramas: vuelve a corregir los videos.', 'warn');
                  }}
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
                const status = r.loading || r.analyzing ? 'analyzing' : statusFromIssues(issues);
                const name = finalName(r);
                const candidates = r.info ? matchFormats(screensForSelect, r.info.width, r.info.height, tol) : [];
                const needsFix = r.info?.kind === 'video' && !r.fixed && !!name && issues.some((i) => i.fixable && i.severity !== 'info');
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
                              {r.info?.kind === 'video' && !!r.info.probe?.audio && (withAudio ? <span className="text-cyan-200"> · 🔊 sale con audio</span> : <span className="text-slate-400"> · 🔇 sale sin audio</span>)}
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
                          {needsFix && (
                            <button type="button" className="btn-primary !py-1.5 text-xs" disabled={!!r.fixing || !!r.analyzing} onClick={() => void fixVideo(r)} title="Medida marcada, fps del cliente, H.264 y tasa de bits para pantallas">
                              <Wand2 className="h-3.5 w-3.5" /> Corregir video
                            </button>
                          )}
                          {r.techPending && r.info && (
                            <button type="button" className="btn-ghost !py-1.5 text-xs" onClick={() => analyze(r.id, r.file, r.info!, true)} title="Video pesado: el análisis puede tardar en el celular">
                              <ScanSearch className="h-3.5 w-3.5" /> Analizar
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
                    {r.analyzing && !r.fixing && (
                      <div className="mt-2">
                        <ProgressBar value={r.analyzing.p} label={`Calidad: ${r.analyzing.label}`} />
                      </div>
                    )}
                    {r.info && barsOf(r) && <BarsAsk bars={barsOf(r)!} width={r.info.width} height={r.info.height} choice={r.barsChoice} busy={!!r.fixing} onChoose={(c) => chooseBars(r, c)} />}
                    {r.techError && <p className="mt-1 text-[11px] text-red-300">No se pudo revisar la calidad: {r.techError}</p>}
                    {r.techPending && <p className="mt-1 text-[11px] text-amber-300">Video pesado para el celular: toca “Analizar” o revísalo en un PC.</p>}
                    {r.tech && !r.analyzing && (
                      <p className={`mt-1 text-[10px] ${r.tech.some((i) => i.severity !== 'info') ? 'text-amber-300' : 'text-emerald-300'}`}>
                        {r.tech.some((i) => i.severity !== 'info') ? 'Calidad revisada: hay observaciones (abajo).' : `✔ Calidad revisada${r.fixed ? ' (versión corregida)' : ''}: sin problemas técnicos.`}
                      </p>
                    )}
                    {r.ocr !== undefined && !r.analyzing && brandCheck(r.ocr, client, clients).own && (
                      <p className="mt-0.5 text-[10px] text-emerald-300">✔ Marca: en el arte se lee «{brandCheck(r.ocr, client, clients).own}».</p>
                    )}
                    {r.ocrError && !r.analyzing && <p className="mt-0.5 text-[10px] text-slate-500">No se pudo leer el texto del arte: {r.ocrError}</p>}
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
              text="Elige el cliente, revisa la fecha y la descripción, y arrastra los artes. La app arma el nombre, revisa la medida, los fps y la calidad de cada arte (negros, congelados, códec, tasa de bits) y corrige lo que haga falta."
            />
          )}
        </Card>
      </div>
    </div>
  );
}
