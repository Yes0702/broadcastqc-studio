import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ClipboardCheck, Copy, Download, Loader2, Pencil, RotateCcw, Save, ScanSearch, ShieldCheck, Trash2, UserPlus, Wand2 } from 'lucide-react';
import type { QCIssue, QCStatus } from '../types';
import { checkDelivery, guessClient, parseFolder, type DeliveryCheck } from '../core/deliveryRules';
import { readMediaInfo, type MediaInfo } from '../core/mediaInfo';
import { convertVideo, stripAudio } from '../core/convert';
import { autoPreset, fixBitrate } from '../core/autoPreset';
import { techQC, verifyFixed } from '../core/techQC';
import { friendlyReadError } from '../core/fileSnapshot';
import { AudioButton } from './AudioButton';
import { Destinations, takeoverHint, useSiteRows } from './Destinations';
import { BarsAsk } from './BarsAsk';
import { removeImageBars } from '../core/imageBars';
import { blackBars, blackBarsIssues, lumaMap, takeoverIssues, type LumaMap } from '../core/takeoverCheck';
import { brandCheck, deliveryBrandIssues, deliverySuspects, readArtText, type Suspect } from '../core/brandCheck';
import { FpsSelect, fpsChoiceIssue, ruleFps, targetFps } from './FpsSelect';
import { isHeavyForDevice } from '../core/device';
import { prepareOutput, type OutputResult, type ValidationEntry } from '../core/deliveryExport';
import { buildZip } from '../core/imageBatch';
import { expandInputs, outputDirs } from '../core/zipInput';
import { statusFromIssues } from '../core/qcRules';
import { campaignTitle, formatDateEs, isTakeover, requiredFpsFor } from '../core/naming';
import { newClient } from '../core/clients';
import { downloadBlob, formatBytes, uid } from '../core/format';
import { STATUS_LABEL } from '../core/report';
import { learnFromDelivery, toast, upsertClient, useStore } from '../store';
import { DropZone } from './DropZone';
import { Card, Empty, ProgressBar, StatusBadge, Toggle } from './ui';

interface Row {
  id: string;
  file: File;
  folder?: string;
  /** Carpetas con que se cargó, para devolverlo igual. */
  path?: string;
  info?: MediaInfo;
  loading: boolean;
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
  /** Video pesado en un celular: se analiza solo si se pide. */
  techPending?: boolean;
  /** Se revisó sin medir el audio (salía sin audio). */
  audioSkipped?: boolean;
  fixing?: { p: number; label: string };
  /** Nombre corregido a mano por el programador. */
  rename?: string;
  editing?: boolean;
  /** Resultado de la última descarga (medida verificada del archivo final). */
  out?: OutputResult;
  /** Con qué ajustes se preparó `out` (si no cambian, el ZIP lo reutiliza). */
  outKey?: string;
}

const curName = (r: Row) => r.rename ?? r.file.name;


export function ValidateView() {
  const clients = useStore((s) => s.clients);
  const tol = useStore((s) => s.tolerancePx);
  const [rows, setRows] = useState<Row[]>([]);
  const [useSuggested, setUseSuggested] = useState(true);
  const [exactSize, setExactSize] = useState(true);
  const [zipPct, setZipPct] = useState<number | null>(null);
  const [filter, setFilter] = useState<'all' | 'problems'>('all');
  /** Por defecto los videos salen sin audio. */
  const [withAudio, setWithAudio] = useState(false);
  const audioRef = useRef(withAudio);
  audioRef.current = withAudio;
  /** Fotogramas con que salen los videos corregidos (29.97 por defecto). */
  const [fpsChoice, setFpsChoice] = useState('auto');
  const [fixingAll, setFixingAll] = useState(false);
  /** Avance de "Corregir todo": cuántos de la tanda ya terminaron. */
  const [batch, setBatch] = useState<string[] | null>(null);
  const thresholds = useStore((s) => s.thresholds);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const ocrQueue = useRef<Promise<unknown>>(Promise.resolve());

  const patch = (id: string, p: Partial<Row>) => setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...p } : r)));
  /** Cierra el editor; si el nombre quedó igual al original o vacío, se descarta la corrección. */
  const finishEdit = (r: Row) => {
    const v = r.rename?.trim();
    patch(r.id, { editing: false, rename: v && v !== r.file.name ? v : undefined });
  };

  const checks = useMemo(() => {
    const m = new Map<string, DeliveryCheck>();
    for (const r of rows) {
      if (!r.info) continue;
      const info = r.fixed ? { ...r.info, fps: r.fixed.fps, width: r.fixed.width, height: r.fixed.height } : r.info;
      m.set(r.id, checkDelivery(curName(r), info, clients, tol, r.folder));
    }
    return m;
  }, [rows, clients, tol]);

  /** Cliente de la pieza: el del nombre o, si el nombre está mal, el que se reconozca en él. */
  const siteRows = useSiteRows();
  const clientOf = (r: Row) => checks.get(r.id)?.client ?? guessClient(curName(r), clients);
  /** Hallazgos del nombre + hallazgos técnicos del arte. */
  /** Por cliente: otros clientes a los que apunta su entrega (todas sus piezas juntas). */
  const suspectsByClient = useMemo(() => {
    const groups = new Map<string, { client: NonNullable<ReturnType<typeof clientOf>>; pieces: { ocr?: string; width?: number; height?: number }[] }>();
    for (const r of rows) {
      const c = clientOf(r);
      if (!c) continue;
      const g = groups.get(c.id) ?? { client: c, pieces: [] };
      g.pieces.push({ ocr: r.ocr, width: r.info?.width, height: r.info?.height });
      groups.set(c.id, g);
    }
    const out = new Map<string, Suspect[]>();
    for (const [id, g] of groups) out.set(id, deliverySuspects(g.pieces, g.client, clients, tol));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, checks, clients, tol]);

  /** ¿Takeover con fps elegidos a mano? Entonces manda lo elegido, no los 15 fps. */
  const tkManual = (r: Row) => fpsChoice !== 'auto' && !!r.info && isTakeover(curName(r), r.info.width, r.info.height, tol, clientOf(r)?.code);
  const reqFps = (r: Row) => (r.info ? ruleFps(fpsChoice, requiredFpsFor(clientOf(r), curName(r), r.info.width, r.info.height), tkManual(r)) : undefined);
  /** Franjas negras del arte (no en takeovers), para preguntar si se quitan. */
  const barsOf = (r: Row) => (r.info && blackBarsIssues(r.id, `${curName(r)} ${r.file.name} ${takeoverHint(clientOf(r), siteRows, r.info.width, r.info.height, tol)}`, r.info.width, r.info.height, r.lum, r.info.kind).length ? blackBars(r.lum, r.info.width, r.info.height) : undefined);
  const chooseBars = (r: Row, c: 'remove' | 'keep') => {
    const next = { ...r, barsChoice: c, fixed: undefined, out: undefined };
    patch(r.id, { barsChoice: c, fixed: undefined, out: undefined });
    if (r.info?.kind === 'video' && (c === 'remove' || r.fixed)) void fixVideo(next);
  };
  const issuesOf = (r: Row): QCIssue[] => {
    const c = clientOf(r);
    return [
      ...(checks.get(r.id)?.issues ?? []).filter((i) => !(tkManual(r) && /^Debe ir a [\d.]+ fps/.test(i.title))),
      ...deliveryBrandIssues(r.id, c ? suspectsByClient.get(c.id) ?? [] : [], c),
      ...(r.info && !r.barsChoice ? blackBarsIssues(r.id, `${curName(r)} ${r.file.name} ${takeoverHint(clientOf(r), siteRows, r.info.width, r.info.height, tol)}`, r.info.width, r.info.height, r.lum, r.info.kind) : []),
      ...(r.info ? takeoverIssues(r.id, `${curName(r)} ${r.file.name} ${takeoverHint(clientOf(r), siteRows, r.info.width, r.info.height, tol)}`, r.info.width, r.info.height, r.lum) : []),
      ...(r.tech ?? []).filter((i) => withAudio || i.category !== 'audio'),
      ...(r.info?.kind === 'video' ? fpsChoiceIssue(r.id, r.fixed?.fps ?? r.info.fps, fpsChoice, reqFps(r)) : []),
    ];
  };
  const statusOf = (r: Row): QCStatus => (r.loading || r.analyzing ? 'analyzing' : r.info ? statusFromIssues(issuesOf(r)) : 'error');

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
    const { items: expanded, messages } = await expandInputs(files, { image: true, video: true });
    for (const m of messages) toast(m.text, m.kind);
    // La carpeta de campaña más cercana (AAMMDD_CLIENTE_…) da el cliente y la campaña aunque el arte esté en una subcarpeta.
    const campFolder = (x: { folder?: string; path?: string }) => (x.path ?? '').split('/').filter(Boolean).reverse().find((seg) => parseFolder(seg)) ?? x.folder;
    const newRows: Row[] = expanded.map((x) => ({ id: uid(), file: x.file, folder: campFolder(x), path: x.path, loading: true }));
    setRows((prev) => [...prev, ...newRows]);
    for (const r of newRows) {
      try {
        const info = await readMediaInfo(r.file);
        patch(r.id, { info, loading: false });
        analyze(r.id, r.file, info);
      } catch (err) {
        patch(r.id, { loading: false, info: { kind: 'image', width: 0, height: 0, error: err instanceof Error ? err.message : String(err) } });
      }
    }
  };

  const counts = { ok: 0, warn: 0, bad: 0 };
  rows.forEach((r) => {
    const s = statusOf(r);
    if (s === 'approved') counts.ok++;
    else if (s === 'warnings') counts.warn++;
    else if (s === 'rejected' || s === 'error') counts.bad++;
  });

  const unknownCodes = [...new Set(rows.map((r) => checks.get(r.id)).filter((c) => c && !c.client && c.parsed).map((c) => c!.parsed!.clientCode))];

  const outName = (r: Row): string => {
    const c = checks.get(r.id);
    let name = r.rename ?? (useSuggested && c?.suggestedName ? c.suggestedName : r.file.name);
    if (r.fixed) name = name.replace(/\.[^.]+$/, '.mp4');
    return name;
  };

  /** Corrige el video: su medida (o la marcada si está dentro de la tolerancia), fps del cliente, H.264 8 bits y tasa de bits para pantallas; luego lo vuelve a revisar. */
  const fixVideo = async (r: Row) => {
    if (!r.info || r.info.kind !== 'video') return;
    // Conserva sus píxeles (takeovers incluidos); solo pasa a la medida marcada si está dentro de la tolerancia y el ajuste está activo.
    let preset = autoPreset(curName(r), clients, { width: r.info.width, height: r.info.height, fps: r.info.fps }, { sizeTol: exactSize ? tol : 0 });
    const req = reqFps(r);
    preset.fps = targetFps(fpsChoice, r.info.fps, req);
    preset = fixBitrate(preset, r.info.probe?.totalBitrateKbps, withAudio && !!r.info.probe?.audio);
    patch(r.id, { fixing: { p: 0, label: 'Preparando…' } });
    try {
      const out = await convertVideo(
        { file: r.file, probe: r.info.probe, options: { preset, rotation: 0, flipH: false, flipV: false, volumeDb: 0, audioMode: withAudio ? 'keep' : 'mute', removeBars: r.barsChoice === 'remove' }, speed: 'superfast' },
        (p, label) => patch(r.id, { fixing: { p, label } }),
      );
      URL.revokeObjectURL(out.url);
      patch(r.id, { fixed: { blob: out.blob, fps: preset.fps, audio: withAudio && !!r.info.probe?.audio, width: preset.width, height: preset.height }, fixing: undefined, out: undefined });
      toast(`Video corregido: ${preset.width}×${preset.height} · ${preset.fps} fps · ${preset.videoBitrateKbps} kbps.`, 'ok');
      const fixedFile = new File([out.blob], curName(r).replace(/\.[^.]+$/, '.mp4'), { type: 'video/mp4' });
      // Verificación rápida: solo lo técnico (lo del contenido no cambia al recodificar).
      patch(r.id, { analyzing: { p: 0.5, label: 'Verificando la versión corregida…' } });
      try {
        patch(r.id, { tech: await verifyFixed(fixedFile, preset, thresholds, r.tech ?? []), analyzing: undefined });
      } catch (err) {
        patch(r.id, { analyzing: undefined, techError: friendlyReadError(err instanceof Error ? err.message : String(err)) });
      }
    } catch (err) {
      patch(r.id, { fixing: undefined });
      toast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  /** Prepara una pieza para entregar: nombre final + medida ajustada y verificada. */
  const prepare = async (r: Row) => {
    const c = checks.get(r.id);
    const name = outName(r);
    const key = [name, withAudio, exactSize, tol, r.barsChoice ?? '', r.fixed ? r.fixed.blob.size : 0].join('|');
    if (r.out && r.outKey === key) return { name, out: r.out };
    let blob: Blob = r.fixed?.blob ?? r.file;
    if (r.info?.kind === 'image' && r.barsChoice === 'remove') blob = (await removeImageBars(blob, r.file.type)).blob;
    const realInfo = r.info && (r.fixed ? { ...r.info, width: r.fixed.width, height: r.fixed.height } : r.info);
    // Takeover (HH)/(VV): la medida que vale es la suya.
    const marked = c?.takeoverTag && realInfo ? { width: realInfo.width, height: realInfo.height } : c?.parsed?.marked;
    let out: OutputResult = realInfo ? await prepareOutput(blob, name, realInfo, marked, tol, exactSize) : { blob, outW: 0, outH: 0, adjusted: false, exact: false, note: 'Sin lectura' };
    const hasAudio = r.fixed ? r.fixed.audio : r.info?.probe ? !!r.info.probe.audio : true;
    if (r.info?.kind === 'video' && !withAudio && hasAudio) out = { ...out, blob: await stripAudio(out.blob, name), note: `${out.note} Sin audio.` };
    patch(r.id, { out, outKey: key });
    return { name, out };
  };

  const entryOf = (r: Row, name: string, out: OutputResult): ValidationEntry => {
    const c = checks.get(r.id);
    return {
      original: r.file.name,
      final: name,
      status: STATUS_LABEL[statusOf(r)],
      marked: c?.parsed?.marked,
      realW: r.info?.width ?? 0,
      realH: r.info?.height ?? 0,
      fps: r.info?.kind === 'video' ? (r.fixed?.fps ?? r.info.fps) : undefined,
      out,
      problems: issuesOf(r).filter((i) => i.severity !== 'info').map((i) => `${i.title}: ${i.detail}`),
    };
  };

  const downloadOne = async (r: Row) => {
    try {
      const { name, out } = await prepare(r);
      downloadBlob(out.blob, name);
      toast(out.note, out.exact || !checks.get(r.id)?.parsed ? 'ok' : 'warn');
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  /** Videos con algo que "Corregir video" arregla. */
  const toFix = rows.filter((r) => r.info?.kind === 'video' && !r.fixed && !r.fixing && issuesOf(r).some((i) => i.fixable && i.severity !== 'info'));
  const fixAll = async () => {
    setFixingAll(true);
    const list = [...toFix];
    setBatch(list.map((x) => x.id));
    try {
      for (const r of list) await fixVideo(r);
    } finally {
      setFixingAll(false);
      setBatch(null);
    }
  };

  const downloadZip = async () => {
    if (!rows.length) return;
    setZipPct(0);
    try {
      const files: { name: string; blob: Blob }[] = [];
      const entries: ValidationEntry[] = [];
      // Misma estructura con que se cargó: sin la carpeta común de arriba (el ZIP ya crea la carpeta con su nombre)
      // y con las subcarpetas que traía. Si todo venía en una sola carpeta, los artes quedan sueltos.
      const { root, dirs } = outputDirs(rows.map((r) => r.path));
      const used = new Set<string>();
      for (const [i, r] of rows.entries()) {
        const { name, out } = await prepare(r);
        const dir = dirs[i] ? `${dirs[i]}/` : '';
        let n = name;
        while (used.has((dir + n).toLowerCase())) n = n.replace(/(\.[^.]+)$/, ' B$1');
        used.add((dir + n).toLowerCase());
        files.push({ name: dir + n, blob: out.blob });
        entries.push(entryOf(r, dir + n, out));
      }
      // Nombre general de la campaña: el del ZIP del ejecutivo si viene bien nombrado; si no, el que comparten los artes.
      const rootName = root.split('/').filter(Boolean).pop();
      const folderOk = rootName && parseFolder(rootName) ? rootName : rows.map((r) => r.folder).find((f) => parseFolder(f));
      const title =
        folderOk ??
        campaignTitle(
          rows.map((r) => {
            const c = checks.get(r.id);
            return { dateCode: c?.parsed?.dateCode, clientCode: c?.client?.code ?? c?.parsed?.clientCode, campaign: c?.campaign ?? c?.parsed?.description };
          }),
          rows[0].folder,
        );
      const zip = await buildZip(files, setZipPct);
      downloadBlob(zip, `${title}.zip`);
      const adjusted = entries.filter((e) => e.out?.adjusted).length;
      toast(`ZIP listo, solo con las piezas. ${adjusted} arte(s) ajustado(s) a la medida marcada.`, 'ok');
    } catch (err) {
      toast(`No se pudo crear el ZIP: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setZipPct(null);
    }
  };

  const learnAll = () => {
    const byClient = new Map<string, { campaign?: string; screens: { name: string; width: number; height: number }[] }>();
    for (const r of rows) {
      const c = checks.get(r.id);
      if (!c?.client || !c.parsed || statusOf(r) === 'rejected') continue;
      const entry = byClient.get(c.client.code) ?? { campaign: c.campaign, screens: [] };
      // Con pantalla se guarda su nombre; sin pantalla queda solo la medida.
      entry.screens.push({ name: c.screenName ?? '', width: c.parsed.marked.width, height: c.parsed.marked.height });
      byClient.set(c.client.code, entry);
    }
    byClient.forEach((v, code) => learnFromDelivery(code, undefined, v.screens));
    toast(byClient.size ? 'Medidas registradas en los clientes.' : 'No hay piezas válidas para registrar.', byClient.size ? 'ok' : 'warn');
  };

  const report = () => {
    const lines = ['*Revisión de nomenclatura, medidas y calidad*', ''];
    for (const r of rows) {
      const s = statusOf(r);
      const c = checks.get(r.id);
      lines.push(`${s === 'approved' ? '✅' : s === 'warnings' ? '⚠️' : '🔎'} ${curName(r)} — ${STATUS_LABEL[s]}`);
      if (r.out) lines.push(`   Entregado en ${r.out.outW}×${r.out.outH} — ${r.out.note}`);
      issuesOf(r).filter((i) => i.severity !== 'info').forEach((i) => lines.push(`   • ${i.title}: ${i.detail}`));
      if (c?.suggestedName && c.suggestedName !== curName(r) && s !== 'approved') lines.push(`   → Debe llamarse: ${c.suggestedName}`);
    }
    return lines.join('\n');
  };

  const visible = filter === 'all' ? rows : rows.filter((r) => statusOf(r) !== 'approved');

  return (
    <div className="space-y-4">
      <DropZone
        onFiles={(f) => void addFiles(f)}
        accept="image/*,video/*,.zip,.mov,.mkv,application/zip,application/x-zip-compressed"
        title="Arrastra la entrega del ejecutivo (archivos o ZIP)"
        subtitle="Se valida el nombre, la medida real (±tolerancia), los fps del cliente y la calidad de cada arte: negros, congelados, códec, tasa de bits…"
        compact={rows.length > 0}
      />
      {unknownCodes.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-warn/30 bg-warn/10 p-3 text-xs text-amber-200">
          Clientes sin registrar: {unknownCodes.join(', ')}
          {unknownCodes.map((code) => (
            <button
              key={code}
              type="button"
              className="btn-ghost !py-1 text-xs"
              onClick={() => {
                upsertClient(newClient(code));
                toast(`Cliente ${code} agregado. Completa sus reglas en Clientes y pantallas.`, 'ok');
              }}
            >
              <UserPlus className="h-3.5 w-3.5" /> Agregar {code}
            </button>
          ))}
        </div>
      )}
      <Card
        title={`Entrega (${rows.length})`}
        icon={<ShieldCheck className="h-4 w-4 text-accent" />}
        actions={
          <div className="flex flex-wrap justify-end gap-2">
            {rows.length > 0 && (
              <button type="button" className="btn-ghost !px-2 !py-1.5" onClick={() => setRows([])} title="Vaciar">
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button type="button" className="btn-ghost !py-1.5 text-xs" disabled={!rows.length} onClick={learnAll} title="Guarda las medidas válidas en cada cliente">
              <Save className="h-3.5 w-3.5" /> Aprender medidas
            </button>
            <button
              type="button"
              className="btn-ghost !py-1.5 text-xs"
              disabled={!rows.length}
              onClick={async () => {
                await navigator.clipboard.writeText(report()).catch(() => undefined);
                toast('Informe copiado: pégalo al ejecutivo por WhatsApp o correo.', 'ok');
              }}
            >
              <Copy className="h-3.5 w-3.5" /> Informe
            </button>
            {(toFix.length > 0 || fixingAll) && (
              <button type="button" className="btn-ghost !py-1.5 text-xs" disabled={fixingAll || rows.some((r) => r.analyzing || r.fixing)} onClick={() => void fixAll()} title="Corrige uno por uno todos los videos con observaciones">
                {fixingAll ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />} {fixingAll ? 'Corrigiendo…' : `Corregir todo (${toFix.length})`}
              </button>
            )}
            <button type="button" className="btn-primary !py-1.5 text-xs" disabled={!rows.length || zipPct !== null} onClick={() => void downloadZip()}>
              <Archive className="h-3.5 w-3.5" /> ZIP corregido
            </button>
          </div>
        }
      >
        {rows.length ? (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2 font-mono text-[11px]">
              <span className="chip text-emerald-300">✓ {counts.ok}</span>
              <span className="chip text-amber-300">! {counts.warn}</span>
              <span className="chip text-red-300">✕ {counts.bad}</span>
              <span className="chip">Tolerancia ±{tol} px</span>
              <button type="button" className="chip ml-auto hover:border-accent/50" onClick={() => setFilter((f) => (f === 'all' ? 'problems' : 'all'))}>
                {filter === 'all' ? 'Ver solo con problemas' : 'Ver todos'}
              </button>
            </div>
            {rows.some((r) => r.info?.kind === 'video') && (
              <div className="mb-2">
                <AudioButton
                  on={withAudio}
                  count={rows.filter((r) => r.info?.kind === 'video').length}
                  onChange={(v) => {
                    setWithAudio(v);
                    const hadFixed = rows.some((r) => r.fixed);
                    // Lo corregido se hizo con o sin audio: vuelve al original.
                    setRows((p) => p.map((r) => ({ ...r, out: undefined, fixed: undefined })));
                    if (hadFixed) toast('Cambió el audio: vuelve a corregir los videos.', 'warn');
                  }}
                />
              </div>
            )}
            <div className="mb-3 grid gap-1 sm:grid-cols-2">
              <Toggle checked={useSuggested} onChange={setUseSuggested} label="Usar el nombre sugerido en el ZIP" />
              <Toggle checked={exactSize} onChange={(v) => { setExactSize(v); setRows((p) => p.map((r) => ({ ...r, out: undefined }))); }} label={`Ajustar a la medida marcada solo si difiere ±${tol} px (si no, conserva sus píxeles)`} />
              {rows.some((r) => r.info?.kind === 'video') && (
                <FpsSelect
                  value={fpsChoice}
                  onChange={(v) => {
                    setFpsChoice(v);
                    // Los ya corregidos vuelven a su original: se revisa de nuevo para mostrar su estado real.
                    rows.filter((r) => r.fixed && r.info).forEach((r) => analyze(r.id, r.file, r.info!, true, true));
                    setRows((p) => p.map((r) => ({ ...r, out: undefined, fixed: undefined })));
                  }}
                />
              )}
            {/* Contadores: cuántas piezas hay y cuántas faltan por corregir. */}
            {(() => {
              const needs = (x: Row) => x.info?.kind === 'video' && !x.fixed && issuesOf(x).some((i) => i.fixable && i.severity !== 'info');
              const fixedN = rows.filter((x) => x.fixed).length;
              const pending = rows.filter((x) => needs(x) || !!x.fixing).length;
              const reviewing = rows.filter((x) => x.loading || x.analyzing).length;
              const box = (label: string, value: number, tone: string) => (
                <div className={`rounded-xl border px-3 py-2 text-center ${tone}`}>
                  <p className="text-[10px] font-semibold uppercase tracking-wide opacity-80">{label}</p>
                  <p className="font-mono text-xl font-bold leading-tight">{value}</p>
                </div>
              );
              return (
                <div className="self-end sm:pl-4">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {box('Artes', rows.length, 'border-white/10 bg-ink-900/60 text-slate-100')}
                    {box('Corregidos', fixedN, 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300')}
                    {box('Faltan por corregir', pending, pending ? 'border-amber-400/40 bg-amber-500/10 text-amber-300' : 'border-white/10 bg-ink-900/60 text-slate-400')}
                    {box('En revisión', reviewing, reviewing ? 'border-cyan-400/30 bg-cyan-500/10 text-cyan-200' : 'border-white/10 bg-ink-900/60 text-slate-400')}
                  </div>
                  {batch && (() => {
                    const done = rows.filter((x) => batch.includes(x.id) && x.fixed).length;
                    return (
                      <div className="mt-2">
                        <ProgressBar value={batch.length ? done / batch.length : 0} label={`Corregidos ${done} de ${batch.length} · faltan ${batch.length - done}`} />
                      </div>
                    );
                  })()}
                </div>
              );
            })()}
            </div>
            {zipPct !== null && <ProgressBar value={zipPct / 100} label={`Empaquetando… ${zipPct.toFixed(0)}%`} />}
            <div className="space-y-2">
              {visible.map((r) => {
                const c = checks.get(r.id);
                const status = statusOf(r);
                const issues = issuesOf(r);
                // Todo lo del nombre; de la revisión técnica solo lo que no es informativo.
                const shown = issuesOf(r).filter((i) => i.severity !== 'info' || (c?.issues ?? []).includes(i));
                const needsFix = r.info?.kind === 'video' && !r.fixed && issues.some((i) => i.fixable && i.severity !== 'info');
                return (
                  <div key={r.id} className="rounded-xl border border-white/[0.06] bg-ink-950/40 p-3">
                    <div className="flex gap-3">
                      <div className="h-14 w-20 shrink-0 overflow-hidden rounded-md bg-black">{r.info?.thumb && <img src={r.info.thumb} alt="" className="h-full w-full object-contain" />}</div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge status={status} />
                          <span className="break-all text-[12px] text-slate-100">{curName(r)}</span>
                          {r.rename && !r.editing && <span className="chip !py-0 !text-[9px] text-cyan-200">corregido</span>}
                        </div>
                        {r.rename && <p className="break-all text-[10px] text-slate-500">Original: {r.file.name}</p>}
                        {r.loading ? (
                          <p className="mt-1 inline-flex items-center gap-1 font-mono text-[11px] text-slate-400">
                            <Loader2 className="h-3 w-3 animate-spin" /> leyendo…
                          </p>
                        ) : (
                          <div className="mt-1 flex flex-wrap gap-1.5 font-mono text-[10px]">
                            {c?.parsed && (
                              <>
                                <span className="chip">📅 {c.parsed.date ? formatDateEs(c.parsed.date) : c.parsed.dateCode}</span>
                                <span className={`chip ${c.client ? 'text-emerald-300' : 'text-amber-300'}`}>{c.parsed.clientCode}</span>
                                {c.campaign && <span className="chip">{c.campaign}</span>}
                                {c.screenName && <span className="chip text-cyan-200">📍 {c.screenName}</span>}
                                <span className="chip">
                                  marcado {c.parsed.marked.tag ? `(${c.parsed.marked.tag})` : `${c.parsed.marked.width}×${c.parsed.marked.height}`}
                                </span>
                              </>
                            )}
                            <span className="chip">
                              real {r.fixed?.width ?? r.info?.width}×{r.fixed?.height ?? r.info?.height}
                              {r.info?.kind === 'video' ? ` · ${r.fixed ? r.fixed.fps : r.info.fps ?? '?'} fps` : ''}
                            </span>
                            <span className="chip">{formatBytes(r.fixed?.blob.size ?? r.file.size)}</span>
                            {r.info?.kind === 'video' && !!r.info.probe?.audio && <span className={`chip ${withAudio ? 'text-cyan-200' : 'text-slate-400'}`}>{withAudio ? '🔊 sale con audio' : '🔇 sale sin audio'}</span>}
                          </div>
                        )}
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        {needsFix && (
                          <button type="button" className="btn-primary !px-2 !py-1 text-[11px]" disabled={!!r.fixing || !!r.analyzing} onClick={() => void fixVideo(r)} title="Medida marcada, fps del cliente, H.264 y tasa de bits para pantallas">
                            <Wand2 className="h-3 w-3" /> Corregir video
                          </button>
                        )}
                        {r.techPending && r.info && (
                          <button type="button" className="btn-ghost !px-2 !py-1 text-[11px]" onClick={() => analyze(r.id, r.file, r.info!, true)} title="Video pesado: el análisis puede tardar en el celular">
                            <ScanSearch className="h-3 w-3" /> Analizar calidad
                          </button>
                        )}
                        <div className="flex gap-1">
                          <button type="button" className="btn-ghost !px-2 !py-1" title="Corregir el nombre" onClick={() => (r.editing ? finishEdit(r) : patch(r.id, { rename: curName(r), editing: true, out: undefined }))}>
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button type="button" className="btn-ghost !px-2 !py-1" title="Descargar esta pieza con el nombre final y la medida ajustada" disabled={!r.info} onClick={() => void downloadOne(r)}>
                            <Download className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <button type="button" className="p-1 text-slate-500 hover:text-red-300" onClick={() => setRows((p) => p.filter((x) => x.id !== r.id))} title="Quitar">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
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
                    {r.info && <Destinations client={clientOf(r)} width={r.fixed?.width ?? r.info.width} height={r.fixed?.height ?? r.info.height} tol={tol} rows={siteRows} />}
                    {r.info && barsOf(r) && <BarsAsk bars={barsOf(r)!} width={r.info.width} height={r.info.height} choice={r.barsChoice} busy={!!r.fixing} onChoose={(c) => chooseBars(r, c)} />}
                    {r.techError && <p className="mt-1 text-[11px] text-red-300">No se pudo revisar la calidad: {r.techError}</p>}
                    {r.techPending && <p className="mt-1 text-[11px] text-amber-300">Video pesado para el celular: toca “Analizar calidad” o revísalo en un PC.</p>}
                    {r.editing && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <input
                          className="input !py-1.5 min-w-0 flex-1 font-mono text-[12px]"
                          value={r.rename ?? ''}
                          autoFocus
                          onChange={(e) => patch(r.id, { rename: e.target.value, out: undefined })}
                          onKeyDown={(e) => e.key === 'Enter' && finishEdit(r)}
                        />
                        {c?.suggestedName && c.suggestedName !== curName(r) && (
                          <button type="button" className="btn-ghost !py-1.5 text-xs" onClick={() => patch(r.id, { rename: c.suggestedName, out: undefined })}>
                            <ClipboardCheck className="h-3.5 w-3.5" /> Usar sugerido
                          </button>
                        )}
                        <button type="button" className="btn-ghost !py-1.5 text-xs" title="Volver al nombre original" onClick={() => patch(r.id, { rename: undefined, editing: false, out: undefined })}>
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" className="btn-primary !py-1.5 text-xs" onClick={() => finishEdit(r)}>
                          Listo
                        </button>
                      </div>
                    )}
                    {r.out && (
                      <p className={`mt-2 rounded-lg border px-2 py-1 font-mono text-[11px] ${r.out.exact ? 'border-ok/30 bg-ok/10 text-emerald-300' : 'border-warn/30 bg-warn/10 text-amber-200'}`}>
                        {r.out.exact ? '✔' : '✘'} Entregada en {r.out.outW}×{r.out.outH} · {r.out.note}
                      </p>
                    )}
                    {r.tech && !r.analyzing && (
                      <p className={`mt-1 text-[10px] ${r.tech.some((i) => i.severity !== 'info') ? 'text-amber-300' : 'text-emerald-300'}`}>
                        {r.tech.some((i) => i.severity !== 'info') ? 'Calidad revisada: hay observaciones (abajo).' : `✔ Calidad revisada${r.fixed ? ' (versión corregida)' : ''}: sin problemas técnicos.`}
                      </p>
                    )}
                    {r.ocr !== undefined && !r.analyzing && brandCheck(r.ocr, clientOf(r), clients).own && (
                      <p className="mt-0.5 text-[10px] text-emerald-300">✔ Marca: en el arte se lee «{brandCheck(r.ocr, clientOf(r), clients).own}».</p>
                    )}
                    {r.ocrError && !r.analyzing && <p className="mt-0.5 text-[10px] text-slate-500">No se pudo leer el texto del arte: {r.ocrError}</p>}
                    {shown.length > 0 && (
                      <ul className="mt-2 space-y-0.5">
                        {shown.map((i) => (
                          <li key={i.id} className={`break-words text-[11px] ${i.severity === 'critical' ? 'text-red-300' : i.severity === 'warning' ? 'text-amber-300' : i.title === 'Nombre sugerido' ? 'font-mono text-cyan-200' : 'text-slate-400'}`}>
                            • <strong className="font-sans">{i.title}:</strong> {i.detail}
                          </li>
                        ))}
                      </ul>
                    )}
                    {!r.rename && useSuggested && c?.suggestedName && c.suggestedName !== r.file.name && (
                      <p className="mt-1 flex items-center gap-1 text-[10px] text-emerald-300">
                        <ClipboardCheck className="h-3 w-3" /> En el ZIP se guardará como el nombre sugerido.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <Empty
            icon={<ShieldCheck className="h-10 w-10" />}
            title="Sin archivos"
            text="Arrastra un ZIP como AAMMDD_CLIENTE_DESCRIPCIÓN.zip o los archivos sueltos. En una sola pasada se revisa el nombre (fecha, cliente, marcación HH/VV) contra la medida real y los fps exigidos, y la calidad de cada arte: negros, congelados, códec, tasa de bits y exposición."
          />
        )}
      </Card>
    </div>
  );
}
