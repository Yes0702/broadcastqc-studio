export type Severity = 'critical' | 'warning' | 'info';
export type QCStatus = 'pending' | 'analyzing' | 'approved' | 'warnings' | 'rejected' | 'error';
export type MediaKind = 'video' | 'image';

export type FitMode = 'contain' | 'contain-blur' | 'cover' | 'stretch';
/** vp8 para WebM: VP9 falla en el núcleo WASM de un hilo; h265 solo funciona con el núcleo multihilo. */
export type VideoCodec = 'h264' | 'h265' | 'vp8';
export type Container = 'mp4' | 'mov' | 'webm';
export type RateControl = 'cbr' | 'vbr';
export type AudioMode = 'keep' | 'normalize' | 'mute';
export type Rotation = 0 | 90 | 180 | 270;

/** Ficha técnica de destino: sirve a la vez como perfil de conversión y como criterio de QC. */
export interface Preset {
  id: string;
  name: string;
  description: string;
  builtIn: boolean;
  width: number;
  height: number;
  fps: number;
  /** Los fps son obligatorios (p. ej. KFC a 15 fps): si no coinciden es un error. */
  fpsRequired?: boolean;
  /** Takeover: 15 fps y hasta 6000 kbps. */
  takeover?: boolean;
  videoCodec: VideoCodec;
  container: Container;
  rateControl: RateControl;
  videoBitrateKbps: number;
  /** Tope de la tasa de bits (kbps): el video nunca la supera. */
  maxrateKbps?: number;
  h264Profile: 'baseline' | 'main' | 'high';
  audioBitrateKbps: number;
  audioSampleRate: number;
  /** Objetivo de sonoridad integrada (LUFS). -23 EBU R128 (TV), -16 web/redes. */
  loudnessTarget: number;
  fit: FitMode;
  /** Si es false, el QC no exige pista de audio (pantallas mudas). */
  audioRequired: boolean;
  /** Si es true, los cuadros congelados largos se reportan como info (spots con placas estáticas). */
  allowStaticFrames: boolean;
  /** Duraciones de spot aceptadas en segundos (vacío = cualquiera). */
  allowedDurations: number[];
  durationToleranceSec: number;
  imageFormat: ImageFormat;
  imageQuality: number;
}

export type ImageFormat = 'jpeg' | 'png' | 'webp' | 'avif';

export interface QCThresholds {
  blackMinSec: number;
  blackPixelThreshold: number;
  freezeMinSec: number;
  freezeNoiseDb: number;
  sceneThreshold: number;
  flashMaxFrames: number;
  silenceDb: number;
  silenceMinSec: number;
  minBitsPerPixel: number;
}

export interface VideoStreamInfo {
  codec: string;
  profile?: string;
  pixFmt?: string;
  width: number;
  height: number;
  fps?: number;
  bitrateKbps?: number;
  sar?: string;
  dar?: string;
  rotation: number;
  colorInfo?: string;
  isHDR: boolean;
  interlaced: boolean;
  is10bit: boolean;
}

export interface AudioStreamInfo {
  codec: string;
  sampleRate?: number;
  channels?: string;
  bitrateKbps?: number;
}

export interface MediaProbe {
  container?: string;
  durationSec?: number;
  totalBitrateKbps?: number;
  video?: VideoStreamInfo;
  audio?: AudioStreamInfo;
  audioStreams: number;
  raw: string;
}

export interface QCIssue {
  id: string;
  severity: Severity;
  category: 'video' | 'audio' | 'tecnico' | 'imagen' | 'contenido' | 'nomenclatura';
  title: string;
  detail: string;
  start?: number;
  end?: number;
  /** Data URL de captura de evidencia. */
  evidence?: string;
  fixable?: boolean;
}

export interface FrameStats {
  time: number;
  meanLuma: number;
  highClipPct: number;
  lowClipPct: number;
  sharpness: number;
  lumaStd?: number;
  thumb?: string;
}

export interface AudioStats {
  integratedLufs?: number;
  truePeakDb?: number;
  lra?: number;
  peakDb?: number;
  rmsDb?: number;
}

export interface QCResult {
  analyzedAt: string;
  presetId: string;
  issues: QCIssue[];
  frames: FrameStats[];
  audio?: AudioStats;
  vfr?: { vfrRatio: number; detected: boolean };
  sha256?: string;
  mode: 'completo' | 'ligero';
  elapsedSec: number;
}

export interface OutputFile {
  name: string;
  blob: Blob;
  url: string;
  /** Motor que hizo la conversión y, si fue el clásico estando elegido el rápido, por qué. */
  engine?: 'rapido' | 'clasico';
  engineNote?: string;
}

export interface MediaItem {
  id: string;
  file: File;
  kind: MediaKind;
  url: string;
  thumb?: string;
  width?: number;
  height?: number;
  durationSec?: number;
  browserPlayable: boolean;
  probe?: MediaProbe;
  status: QCStatus;
  progress: number;
  progressLabel?: string;
  qc?: QCResult;
  error?: string;
  output?: OutputFile;
  /** Perfil propio (pieza que llega desde Preparar y nombrar: su medida marcada y los fps del cliente). */
  preset?: Preset;
  /** Análisis del modo Estándar de Convertir (se revisa al cargar y se corrige al convertir). */
  std?: StdCheck;
}

export interface StdCheck {
  state: 'queued' | 'analyzing' | 'done' | 'error';
  p?: number;
  label?: string;
  issues?: QCIssue[];
  bars?: { top: number; bottom: number; left: number; right: number };
  barsChoice?: 'remove' | 'keep';
  error?: string;
  /** Se revisó sin medir el audio (salía sin audio). */
  audioSkipped?: boolean;
}

export interface ConvertOptions {
  preset: Preset;
  rotation: Rotation;
  flipH: boolean;
  flipV: boolean;
  volumeDb: number;
  audioMode: AudioMode;
  trimStart?: number;
  trimEnd?: number;
  /** Quitar franjas negras: se detectan con cropdetect y se recorta antes de llevar a la medida. */
  removeBars?: boolean;
  /** Recorte ya calculado (ancho, alto, x, y). */
  crop?: { w: number; h: number; x: number; y: number };
}

export interface EngineState {
  loaded: boolean;
  loading: boolean;
  multiThread: boolean;
  busy: boolean;
  error?: string;
}
