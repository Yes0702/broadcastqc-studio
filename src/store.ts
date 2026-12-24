import { useSyncExternalStore } from 'react';
import type { ConvertOptions, MediaItem, Preset, QCThresholds } from './types';
import { loadPresets, loadThresholds, savePresets, saveThresholds } from './presets/presets';
import { uid, extOf } from './core/format';
import { videoThumbnail, statsFromBlob } from './core/frameSampler';
import { runFullVideoQC, runLightVideoQC } from './core/qcVideo';
import { evaluateImage, statusFromIssues } from './core/qcRules';
import { convertVideo, type EncodeSpeed } from './core/convert';
import type { StdCheck } from './types';
import { engine } from './core/ffmpegEngine';
import { isHeavyForDevice } from './core/device';
import { sha256File } from './core/hash';
import type { ReportOptions } from './core/report';
import type { Client } from './core/naming';
import { isTakeover, learn, parseName } from './core/naming';
import { findClient, loadClients, loadTolerance, saveClients, saveTolerance } from './core/clients';
import { applyManual, autoPreset, standardPreset, type ManualSettings } from './core/autoPreset';
import { readMediaInfo } from './core/mediaInfo';
import { techQC } from './core/techQC';
import { blackBars, blackBarsIssues, lumaMap } from './core/takeoverCheck';
import { extractFrame } from './core/convert';

export type Tab = 'naming' | 'validate' | 'convert' | 'images' | 'clients' | 'network';
export type Role = 'ejecutivo' | 'programador';

export const ROLE_TABS: Record<Role, Tab[]> = {
  ejecutivo: ['naming', 'clients', 'network'],
  programador: ['validate', 'convert', 'images', 'clients', 'network'],
};

export interface Toast {
  id: string;
  kind: 'ok' | 'warn' | 'error' | 'info';
  text: string;
}

export interface AppState {
  role: Role;
  tab: Tab;
  clients: Client[];
  tolerancePx: number;
  items: MediaItem[];
  selectedId?: string;
  presets: Preset[];
  activePresetId: string;
  thresholds: QCThresholds;
  report: ReportOptions;
  toasts: Toast[];
  convertSpeed: EncodeSpeed;
  /** Copia de trabajo del preset para el panel de conversión (no altera el preset guardado). */
  convertPreset?: Preset;
  convertOverrides: Omit<ConvertOptions, 'preset'>;
  /** Ajustes manuales de Convertir (lo vacío queda automático). */
  convertManual: ManualSettings;
  /** Convertir: Estándar (su medida, 29.97 fps, 5000 kbps) o Pro (todos los ajustes). */
  convertMode: ConvertMode;
}

export type ConvertMode = 'estandar' | 'pro';

const VIDEO_EXT = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', 'wmv', 'mpg', 'mpeg', 'ts', 'mts', 'm2ts', 'mxf', 'flv', '3gp'];
const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'bmp', 'heic', 'heif', 'tif', 'tiff'];

export function kindOf(file: File): 'video' | 'image' | null {
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('image/')) return 'image';
  const ext = extOf(file.name);
  if (VIDEO_EXT.includes(ext)) return 'video';
  if (IMAGE_EXT.includes(ext)) return 'image';
  return null;
}

const REPORT_KEY = 'bqc.report.v1';
const ROLE_KEY = 'bqc.role.v1';
const MANUAL_KEY = 'bqc.convman.v1';
const MODE_KEY = 'bqc.convmode.v1';
const initialRole: Role = localStorage.getItem(ROLE_KEY) === 'programador' ? 'programador' : 'ejecutivo';
const ACTIVE_KEY = 'bqc.activePreset.v1';

function initialReport(): ReportOptions {
  try {
    return { company: '', client: '', includeInfo: false, ...(JSON.parse(localStorage.getItem(REPORT_KEY) ?? '{}') as Partial<ReportOptions>) };
  } catch {
    return { company: '', client: '', includeInfo: false };
  }
}

let state: AppState = {
  role: initialRole,
  tab: ROLE_TABS[initialRole][0],
  clients: loadClients(),
  tolerancePx: loadTolerance(),
  items: [],
  presets: loadPresets(),
  activePresetId: localStorage.getItem(ACTIVE_KEY) ?? 'broadcast-tv-hd',
  thresholds: loadThresholds(),
  report: initialReport(),
  toasts: [],
  convertSpeed: 'veryfast',
  convertOverrides: { rotation: 0, flipH: false, flipV: false, volumeDb: 0, audioMode: 'mute' },
  convertMode: localStorage.getItem(MODE_KEY) === 'pro' ? 'pro' : 'estandar',
  convertManual: (() => {
    try {
      return JSON.parse(localStorage.getItem(MANUAL_KEY) ?? '{}') as ManualSettings;
    } catch {
      return {};
    }
  })(),
};

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)): void {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  emit();
}

export function getState(): AppState {
  return state;
}

export function useStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => selector(state),
  );
}

export function useEngine() {
  return useSyncExternalStore(
    (cb) => engine.subscribe(cb),
    () => engineSnapshot(),
  );
}

let lastEngine = { loaded: false, loading: false, multiThread: false, busy: false, error: undefined as string | undefined };
function engineSnapshot() {
  const s = { loaded: engine.loaded, loading: engine.loading, multiThread: engine.multiThread, busy: engine.busy, error: engine.error };
  if (Object.keys(s).some((k) => s[k as keyof typeof s] !== lastEngine[k as keyof typeof s])) lastEngine = s;
  return lastEngine;
}

// ---------------------------------------------------------------- helpers

export function activePreset(s: AppState = state): Preset {
  return s.presets.find((p) => p.id === s.activePresetId) ?? s.presets[0];
}

export function toast(text: string, kind: Toast['kind'] = 'info'): void {
  const t: Toast = { id: uid(), kind, text };
  setState((s) => ({ toasts: [...s.toasts, t] }));
  setTimeout(() => setState((s) => ({ toasts: s.toasts.filter((x) => x.id !== t.id) })), kind === 'error' ? 7000 : 4000);
}

function patchItem(id: string, patch: Partial<MediaItem>): void {
  setState((s) => ({ items: s.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) }));
}

const getItem = (id: string) => state.items.find((i) => i.id === id);

// ---------------------------------------------------------------- acciones

export function setTab(tab: Tab): void {
  setState({ tab });
}

export function setRole(role: Role): void {
  localStorage.setItem(ROLE_KEY, role);
  setState((s) => ({ role, tab: ROLE_TABS[role].includes(s.tab) ? s.tab : ROLE_TABS[role][0] }));
}

export function setClients(clients: Client[]): void {
  saveClients(clients);
  setState({ clients });
}

export function upsertClient(client: Client): void {
  const exists = state.clients.some((c) => c.id === client.id);
  setClients(exists ? state.clients.map((c) => (c.id === client.id ? client : c)) : [...state.clients, client]);
}

export function deleteClient(id: string): void {
  setClients(state.clients.filter((c) => c.id !== id));
}

export function setTolerance(px: number): void {
  const v = Math.max(0, Math.min(50, Math.round(px)));
  saveTolerance(v);
  setState({ tolerancePx: v });
}

/** Aprende campaña y pantallas/medidas de una entrega del cliente. */
export function learnFromDelivery(code: string, campaign: string | undefined, screens: { name: string; width: number; height: number }[]): void {
  const c = findClient(state.clients, code);
  if (!c) return;
  upsertClient(learn(c, campaign, screens));
}

export function setActivePreset(id: string): void {
  localStorage.setItem(ACTIVE_KEY, id);
  setState({ activePresetId: id, convertPreset: undefined });
}

export function convertPresetOf(s: AppState = state): Preset {
  return s.convertPreset ?? activePreset(s);
}

export function updatePresets(presets: Preset[]): void {
  savePresets(presets);
  setState((s) => ({ presets, activePresetId: presets.some((p) => p.id === s.activePresetId) ? s.activePresetId : presets[0].id, convertPreset: undefined }));
}

export function updateThresholds(t: QCThresholds): void {
  saveThresholds(t);
  setState({ thresholds: t });
}

export function updateReport(r: Partial<ReportOptions>): void {
  const report = { ...state.report, ...r };
  localStorage.setItem(REPORT_KEY, JSON.stringify(report));
  setState({ report });
}

export async function addFiles(files: FileList | File[], extra?: (file: File, index: number) => Partial<MediaItem>): Promise<MediaItem[]> {
  const list = Array.from(files);
  const accepted: MediaItem[] = [];
  let rejected = 0;
  for (const [index, file] of list.entries()) {
    const kind = kindOf(file);
    if (!kind) {
      rejected++;
      continue;
    }
    accepted.push({
      id: uid(),
      file,
      kind,
      url: URL.createObjectURL(file),
      browserPlayable: false,
      status: 'pending',
      progress: 0,
      ...extra?.(file, index),
    });
  }
  if (rejected) toast(`${rejected} archivo(s) ignorado(s): formato no soportado.`, 'warn');
  if (!accepted.length) return [];
  setState((s) => ({ items: [...s.items, ...accepted], selectedId: s.selectedId ?? accepted[0].id }));

  for (const it of accepted) {
    if (it.kind === 'video') {
      const meta = await videoThumbnail(it.url);
      if (meta) patchItem(it.id, { thumb: meta.thumb, width: meta.width, height: meta.height, durationSec: meta.duration, browserPlayable: true });
      if (isHeavyForDevice(it.file.size)) {
        toast(`"${it.file.name}" pesa más de 250 MB: en este móvil el QC completo puede tardar mucho. Usa el QC ligero o analízalo en un PC.`, 'warn');
      }
    } else {
      try {
        const bmp = await createImageBitmap(it.file);
        const w = 320;
        const h = Math.round((bmp.height / bmp.width) * w);
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        c.getContext('2d')?.drawImage(bmp, 0, 0, w, h);
        patchItem(it.id, { thumb: c.toDataURL('image/jpeg', 0.75), width: bmp.width, height: bmp.height, browserPlayable: true });
        bmp.close();
      } catch {
        patchItem(it.id, { error: 'El navegador no puede abrir esta imagen (¿HEIC/TIFF?). Conviértela a JPG.' });
      }
    }
  }
  return accepted;
}

export function removeItem(id: string): void {
  const it = getItem(id);
  if (it) {
    URL.revokeObjectURL(it.url);
    if (it.output) URL.revokeObjectURL(it.output.url);
  }
  setState((s) => {
    const items = s.items.filter((x) => x.id !== id);
    return { items, selectedId: s.selectedId === id ? items[0]?.id : s.selectedId };
  });
}

export function clearItems(): void {
  state.items.forEach((it) => {
    URL.revokeObjectURL(it.url);
    if (it.output) URL.revokeObjectURL(it.output.url);
  });
  setState({ items: [], selectedId: undefined });
}

export function selectItem(id: string): void {
  setState({ selectedId: id });
}

/** Objetivo automático de la pieza (nombre → cliente y medida marcada; si no, su propia medida). Se guarda en la pieza. */
async function presetFor(it: MediaItem): Promise<Preset> {
  if (it.preset) return it.preset;
  let own = { width: it.width ?? it.probe?.video?.width, height: it.height ?? it.probe?.video?.height, fps: it.probe?.video?.fps };
  if (it.kind === 'video' && (!own.width || !own.fps)) {
    const info = await readMediaInfo(it.file).catch(() => undefined);
    if (info) own = { width: own.width ?? info.width, height: own.height ?? info.height, fps: own.fps ?? info.fps };
  }
  const preset = autoPreset(it.file.name, state.clients, own);
  patchItem(it.id, { preset });
  return preset;
}

export async function runQC(id: string, mode: 'auto' | 'full' | 'light' = 'auto'): Promise<void> {
  const it = getItem(id);
  if (!it || it.status === 'analyzing') return;
  const thresholds = state.thresholds;
  patchItem(id, { status: 'analyzing', progress: 0, progressLabel: 'En cola…', error: undefined });

  try {
    const preset = await presetFor(it);
    if (it.kind === 'image') {
      const stats = await statsFromBlob(it.file, 0);
      const bmpW = it.width ?? 0;
      const bmpH = it.height ?? 0;
      const fullStats = { ...stats, lumaStd: stats.lumaStd ?? 20 };
      const issues = evaluateImage(bmpW, bmpH, it.file.size, fullStats, preset);
      const sha256 = await sha256File(it.file).catch(() => undefined);
      patchItem(id, {
        status: statusFromIssues(issues),
        progress: 1,
        progressLabel: undefined,
        qc: { analyzedAt: new Date().toISOString(), presetId: preset.id, issues, frames: [stats], mode: 'completo', elapsedSec: 0, sha256 },
      });
      return;
    }

    const light = mode === 'light' || (mode === 'auto' && isHeavyForDevice(it.file.size));
    if (light) {
      if (!it.browserPlayable) throw new Error('El navegador no puede reproducir este archivo: el QC ligero no es posible. Usa el QC completo.');
      const qc = await runLightVideoQC(it.file, it.url, it, preset, thresholds, (p, label) => patchItem(id, { progress: p, progressLabel: label }));
      patchItem(id, { qc, status: statusFromIssues(qc.issues), progress: 1, progressLabel: undefined });
      return;
    }

    const { result, probe, posterThumb } = await runFullVideoQC(it.file, preset, thresholds, (p, label) => patchItem(id, { progress: p, progressLabel: label }), it.probe);
    const current = getItem(id);
    patchItem(id, {
      qc: result,
      probe,
      status: statusFromIssues(result.issues),
      progress: 1,
      progressLabel: undefined,
      thumb: current?.thumb ?? posterThumb,
      width: current?.width ?? probe.video?.width,
      height: current?.height ?? probe.video?.height,
      durationSec: current?.durationSec ?? probe.durationSec,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    patchItem(id, { status: 'error', error: msg, progressLabel: undefined });
    toast(`Error analizando "${it.file.name}": ${msg}`, 'error');
  }
}

export async function runQCAll(): Promise<void> {
  const ids = state.items.filter((i) => i.status === 'pending' || i.status === 'error').map((i) => i.id);
  for (const id of ids) await runQC(id);
  if (ids.length) toast(`Análisis terminado: ${ids.length} archivo(s).`, 'ok');
}

export async function convertItem(id: string): Promise<void> {
  const it = getItem(id);
  if (!it || it.kind !== 'video') return;
  patchItem(id, { progress: 0, progressLabel: 'En cola para convertir…', error: undefined });
  try {
    const std = state.convertMode === 'estandar';
    const preset = std ? await standardFor(it) : applyManual(state.convertPreset ?? (await presetFor(it)), state.convertManual);
    // Estándar: sin rotar, voltear ni recortar; solo el audio (con o sin).
    const options = std
      ? { rotation: 0 as const, flipH: false, flipV: false, volumeDb: 0, audioMode: state.convertOverrides.audioMode === 'mute' ? ('mute' as const) : ('keep' as const), preset, removeBars: it.std?.barsChoice === 'remove' }
      : { ...state.convertOverrides, preset };
    if (it.output) URL.revokeObjectURL(it.output.url);
    const out = await convertVideo(
      { file: it.file, probe: it.probe, qc: it.qc, options, speed: state.convertSpeed },
      (p, label) => patchItem(id, { progress: p, progressLabel: label }),
    );
    patchItem(id, { output: out, progress: 1, progressLabel: undefined });
    toast(`Convertido: ${out.name}`, 'ok');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    patchItem(id, { error: msg, progressLabel: undefined });
    toast(`Error convirtiendo "${it.file.name}": ${msg}`, 'error');
  }
}

let stdQueue: Promise<void> = Promise.resolve();

function patchStd(id: string, patch: Partial<StdCheck>): void {
  const it = getItem(id);
  patchItem(id, { std: { ...(it?.std ?? { state: 'queued' }), ...patch } });
}

/** Estándar: revisa el video contra su objetivo (su medida, 29.97 fps, 5000 kbps) y busca franjas negras. Uno a la vez. */
export function analyzeStandard(id: string): void {
  const first = getItem(id);
  if (!first || first.kind !== 'video' || first.std) return;
  patchStd(id, { state: 'queued', label: 'En cola para revisar…', p: 0 });
  stdQueue = stdQueue.then(async () => {
    const it = getItem(id);
    if (!it) return;
    try {
      patchStd(id, { state: 'analyzing', p: 0.02, label: 'Leyendo el video…' });
      const preset = await standardFor(it);
      const skipAudio = state.convertOverrides.audioMode === 'mute';
      const res = await techQC(it.file, 'video', preset, state.thresholds, (p, label) => patchStd(id, { p: p * 0.9, label }), it.probe, skipAudio);
      if (res.probe) patchItem(id, { probe: res.probe });
      patchStd(id, { p: 0.93, label: 'Buscando franjas negras…' });
      const d = res.probe?.durationSec ?? it.durationSec ?? 2;
      const frames: Blob[] = res.ocrFrames?.length ? [...res.ocrFrames] : [];
      if (!frames.length) for (const t of [0.3, 0.7]) frames.push(await extractFrame(it.file, Math.max(0, d * t)).catch(() => new Blob()));
      const lum = await lumaMap(frames.filter((f) => f.size)).catch(() => undefined);
      const barsIssues = blackBarsIssues(id, it.file.name, preset.width, preset.height, lum, 'video');
      const bars = barsIssues.length ? blackBars(lum, preset.width, preset.height) : undefined;
      patchStd(id, { state: 'done', p: 1, label: undefined, issues: [...res.issues, ...barsIssues], bars, audioSkipped: skipAudio && !!res.probe?.audio });
    } catch (err) {
      patchStd(id, { state: 'error', label: undefined, error: err instanceof Error ? err.message : String(err) });
    }
  });
}

/** Al pasar a "con audio": se vuelven a revisar los que se revisaron sin medir el audio (se conserva la elección de franjas). */
export function recheckAudio(): void {
  for (const it of state.items) {
    if (it.std?.state === 'done' && it.std.audioSkipped) {
      const barsChoice = it.std.barsChoice;
      patchItem(it.id, { std: undefined });
      analyzeStandard(it.id);
      if (barsChoice) patchStd(it.id, { barsChoice });
    }
  }
}

export function setBarsChoice(id: string, c: 'remove' | 'keep'): void {
  const it = getItem(id);
  if (it?.output) URL.revokeObjectURL(it.output.url);
  patchItem(id, { output: undefined });
  patchStd(id, { barsChoice: c });
}

export function setConvertMode(m: ConvertMode): void {
  localStorage.setItem(MODE_KEY, m);
  setState({ convertMode: m });
}

/** Objetivo del modo Estándar: la medida y orientación del video; takeovers a 15 fps. */
export function standardTarget(it: MediaItem, clients: Client[], tol: number): Preset {
  const v = it.probe?.video;
  const w = it.width ?? v?.width;
  const h = it.height ?? v?.height;
  const code = parseName(it.file.name)?.clientCode;
  const client = code ? findClient(clients, code) : undefined;
  return standardPreset({ width: w, height: h, rotation: v?.rotation }, isTakeover(it.file.name, w, h, tol, client?.code ?? code));
}

async function standardFor(it: MediaItem): Promise<Preset> {
  if (!(it.width ?? it.probe?.video?.width)) {
    const info = await readMediaInfo(it.file).catch(() => undefined);
    if (info) return standardPreset({ width: info.width, height: info.height, rotation: it.probe?.video?.rotation }, isTakeover(it.file.name, info.width, info.height, state.tolerancePx));
  }
  return standardTarget(it, state.clients, state.tolerancePx);
}

export function setConvertManual(m: ManualSettings): void {
  const clean = Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined)) as ManualSettings;
  localStorage.setItem(MANUAL_KEY, JSON.stringify(clean));
  setState({ convertManual: clean });
}

export async function convertAll(): Promise<void> {
  const ids = state.items.filter((i) => i.kind === 'video').map((i) => i.id);
  for (const id of ids) {
    await convertItem(id);
  }
}

export function cancelEngineWork(): void {
  engine.cancel();
  setState((s) => ({
    items: s.items.map((it) => (it.progressLabel ? { ...it, status: it.status === 'analyzing' ? 'pending' : it.status, progressLabel: undefined, progress: 0 } : it)),
  }));
  toast('Proceso cancelado. El motor se recargará en la próxima tarea.', 'warn');
}
