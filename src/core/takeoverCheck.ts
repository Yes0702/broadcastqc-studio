/**
 * Takeovers de KFC: el arte se reparte en una cuadrícula según los splitters (bloques de 2×2 pantallas).
 * Con dos splitters (4 columnas × 2 filas) el orden de las pantallas físicas es:
 *   1 2 5 6
 *   3 4 7 8
 * Las posiciones sin pantalla van en negro (7x1: la 8; 5x1: 6, 7 y 8). Es solo un aviso, no bloquea.
 */
import type { QCIssue } from '../types';

/** Brillo (0–255) de cada punto del arte, ya reducido. En videos, el máximo de los cuadros leídos. */
export interface LumaMap {
  w: number;
  h: number;
  data: number[];
}

const MAP_W = 96;
const MAP_H = 48;

export async function lumaMap(frames: Blob[]): Promise<LumaMap | undefined> {
  if (!frames.length) return undefined;
  const data = new Array<number>(MAP_W * MAP_H).fill(0);
  const c = document.createElement('canvas');
  c.width = MAP_W;
  c.height = MAP_H;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  for (const b of frames) {
    const bmp = await createImageBitmap(b);
    ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(bmp, 0, 0, MAP_W, MAP_H);
    bmp.close();
    const px = ctx.getImageData(0, 0, MAP_W, MAP_H).data;
    for (let i = 0; i < MAP_W * MAP_H; i++) {
      const y = 0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2];
      if (y > data[i]) data[i] = y;
    }
  }
  return { w: MAP_W, h: MAP_H, data };
}

export interface TakeoverLayout {
  label: string;
  cols: number;
  rows: number;
  /** Número de pantalla en cada celda (fila por fila); 0 = sin pantalla (va en negro). */
  cells: number[];
  /** Número de cada posición de la cuadrícula completa (para nombrar las que van en negro). */
  pos: number[];
}

const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(6, b * 0.01);

/** Cuadrícula del takeover según el nombre (2x1 … 8x1, HH/VV, Splitter) y la medida. Sin cuadrícula conocida: undefined. */
export function takeoverLayout(name: string, width: number, height: number): TakeoverLayout | undefined {
  const up = name.toUpperCase().replace(/_/g, ' ');
  const m = /(?:^|[^0-9])([2-8])\s*[X*×]\s*1(?![0-9])/.exec(up);
  if (!m || /LINEAL|DOBLE\s*CARA/.test(up)) return undefined;
  const n = Number(m[1]);
  const vv = /\b(VV|VT|VERTICAL)\b|VV\b/.test(up) && !/\bHH\b/.test(up);
  const is = (w: number, h: number) => near(width, w) && near(height, h);
  const pick = (count: number, order: number[]) => order.map((p) => (p <= count ? p : 0));
  const grid4 = [1, 2, 5, 6, 3, 4, 7, 8];
  const grid2 = [1, 2, 3, 4];
  const label = `${n}x1 ${vv ? 'VV' : 'HH'}`;
  if (/SPLITTER/.test(up) && n === 5 && is(2880, 1080)) return { label: '5x1 Splitter HH', cols: 3, rows: 2, cells: [1, 2, 5, 3, 4, 0], pos: [1, 2, 5, 3, 4, 6] };
  if (vv) {
    if (n >= 5 && n <= 7 && is(2160, 1920)) return { label, cols: 4, rows: 2, cells: pick(n, grid4), pos: grid4 };
    if (n === 8 && is(4320, 3840)) return { label, cols: 4, rows: 2, cells: grid4, pos: grid4 };
    if ((n === 3 || n === 4) && is(1080, 1920)) return { label, cols: 2, rows: 2, cells: pick(n, grid2), pos: grid2 };
  } else {
    if ((n === 5 || n === 6) && is(3840, 1080)) return { label, cols: 4, rows: 2, cells: pick(n, grid4), pos: grid4 };
    if ((n === 3 || n === 4) && is(3412, 1920)) return { label, cols: 2, rows: 2, cells: pick(n, grid2), pos: grid2 };
  }
  return undefined;
}

/** Fracción de puntos con contenido (no negros) en el centro de una celda. */
function filled(map: LumaMap, layout: TakeoverLayout, idx: number): number {
  const col = idx % layout.cols;
  const row = Math.floor(idx / layout.cols);
  const cw = map.w / layout.cols;
  const ch = map.h / layout.rows;
  // Se deja un margen del 12 % para no contar el borde de la celda vecina.
  const x0 = Math.floor(col * cw + cw * 0.12);
  const x1 = Math.ceil((col + 1) * cw - cw * 0.12);
  const y0 = Math.floor(row * ch + ch * 0.12);
  const y1 = Math.ceil((row + 1) * ch - ch * 0.12);
  let lit = 0;
  let all = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      all++;
      if (map.data[y * map.w + x] > 32) lit++;
    }
  return all ? lit / all : 0;
}

export function takeoverIssues(id: string, name: string, width: number, height: number, map: LumaMap | undefined): QCIssue[] {
  if (!map) return [];
  const layout = takeoverLayout(name, width, height);
  if (!layout) return [];
  const shouldBeBlack: number[] = [];
  const emptyScreens: number[] = [];
  layout.cells.forEach((screen, i) => {
    const f = filled(map, layout, i);
    if (screen === 0 && f > 0.04) shouldBeBlack.push(i);
    if (screen > 0 && f < 0.005) emptyScreens.push(screen);
  });
  const where = (i: number) => `${layout.pos[i]} (${Math.floor(i / layout.cols) === 0 ? 'arriba' : 'abajo'}, columna ${(i % layout.cols) + 1})`;
  const grid = Array.from({ length: layout.rows }, (_, r) => layout.cells.slice(r * layout.cols, (r + 1) * layout.cols).map((s) => (s ? String(s) : '■')).join(' ')).join(' / ');
  const out: QCIssue[] = [];
  if (shouldBeBlack.length)
    out.push({
      id: `tk-b-${id}`,
      severity: 'warning',
      category: 'contenido',
      title: 'Takeover: contenido donde no hay pantalla',
      detail: `En el ${layout.label} ${shouldBeBlack.length === 1 ? 'la posición' : 'las posiciones'} ${shouldBeBlack.map(where).join(' y ')} ${shouldBeBlack.length === 1 ? 'debe' : 'deben'} ir en negro (cuadrícula ${grid}; ■ = negro). Revisa que el arte esté armado con el acomodo de Broadsign.`,
    });
  if (emptyScreens.length)
    out.push({
      id: `tk-e-${id}`,
      severity: 'warning',
      category: 'contenido',
      title: 'Takeover: pantalla en negro',
      detail: `En el ${layout.label} ${emptyScreens.length === 1 ? 'la pantalla' : 'las pantallas'} ${emptyScreens.join(', ')} ${emptyScreens.length === 1 ? 'queda' : 'quedan'} en negro (cuadrícula ${grid}). Puede que el arte esté corrido o sea de otra configuración.`,
    });
  return out;
}

/** Franjas negras en los bordes (px de la medida real): arriba, abajo, izquierda, derecha. */
export interface BlackBars {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * Franjas negras: filas o columnas del borde que están en negro en todos los cuadros leídos.
 * Tiene que cubrir todo el ancho (o todo el alto) y terminar en un borde recto donde empieza la imagen.
 * Se cuentan desde un 4 % del alto o un 2 % del ancho (2 puntos del mapa), para no avisar por un borde fino.
 */
export function blackBars(map: LumaMap | undefined, width: number, height: number): BlackBars | undefined {
  if (!map || !width || !height) return undefined;
  const dark = (x: number, y: number) => map.data[y * map.w + x] <= 20;
  const rowDark = (y: number) => {
    for (let x = 0; x < map.w; x++) if (!dark(x, y)) return false;
    return true;
  };
  const colDark = (x: number) => {
    for (let y = 0; y < map.h; y++) if (!dark(x, y)) return false;
    return true;
  };
  let t = 0;
  while (t < map.h && rowDark(t)) t++;
  if (t >= map.h) return undefined; // todo negro: eso lo avisa la revisión de negros
  let b = 0;
  while (b < map.h - t && rowDark(map.h - 1 - b)) b++;
  let l = 0;
  while (l < map.w && colDark(l)) l++;
  let r = 0;
  while (r < map.w - l && colDark(map.w - 1 - r)) r++;
  // Una franja de verdad termina en una línea recta donde empieza la imagen: la fila (o columna) siguiente
  // ya tiene contenido en casi todo el ancho. Si sigue casi toda negra (un recuadro negro con un logo o un
  // texto, como el de TOTTO), es parte del diseño y no se cuenta.
  const rowLit = (y: number) => {
    let n = 0;
    for (let x = 0; x < map.w; x++) if (!dark(x, y)) n++;
    return n / map.w;
  };
  const colLit = (x: number) => {
    let n = 0;
    for (let y = 0; y < map.h; y++) if (!dark(x, y)) n++;
    return n / map.h;
  };
  // Después del borde, la imagen sigue: en las siguientes filas (~12 % del alto) ninguna vuelve a quedar casi negra.
  // Debajo del texto de un recuadro negro (logo) vuelve el negro, y eso delata que es diseño.
  const edge = (lit: (i: number) => number, i: number, step: number, size: number) => {
    const k = Math.max(3, Math.round(size * 0.12));
    let first = 0;
    for (let j = 0; j < k; j++) {
      const y = i + j * step;
      if (y < 0 || y >= size) break;
      const v = lit(y);
      if (j < 2) first = Math.max(first, v);
      if (v < 0.3) return false;
    }
    return first >= 0.6;
  };
  if (t && !edge(rowLit, t, 1, map.h)) t = 0;
  if (b && !edge(rowLit, map.h - 1 - b, -1, map.h)) b = 0;
  if (l && !edge(colLit, l, 1, map.w)) l = 0;
  if (r && !edge(colLit, map.w - 1 - r, -1, map.w)) r = 0;
  const bars = {
    top: t >= 2 ? Math.round((t * height) / map.h) : 0,
    bottom: b >= 2 ? Math.round((b * height) / map.h) : 0,
    left: l >= 2 ? Math.round((l * width) / map.w) : 0,
    right: r >= 2 ? Math.round((r * width) / map.w) : 0,
  };
  return bars.top || bars.bottom || bars.left || bars.right ? bars : undefined;
}

/** Aviso de franjas negras (no en takeovers: ahí las posiciones sin pantalla van en negro a propósito). */
export function blackBarsIssues(id: string, name: string, width: number, height: number, map: LumaMap | undefined, kind: 'video' | 'image' | string | undefined): QCIssue[] {
  if (takeoverLayout(name, width, height) || /TAKE\s*-?\s*OVER/i.test(name)) return [];
  const bars = blackBars(map, width, height);
  if (!bars) return [];
  const where = [
    bars.top && `arriba (~${bars.top} px)`,
    bars.bottom && `abajo (~${bars.bottom} px)`,
    bars.left && `a la izquierda (~${bars.left} px)`,
    bars.right && `a la derecha (~${bars.right} px)`,
  ].filter(Boolean);
  const fix = 'Se pregunta en la pieza si quitarlas: al quitarlas, el contenido queda estirado.';
  void kind;
  return [
    {
      id: `bars-${id}`,
      severity: 'warning',
      category: 'video',
      title: 'Franjas negras',
      detail: `El contenido no llena la pantalla: hay franja negra ${where.join(', ')}. Si no es parte del diseño, se verá con bordes negros en la pantalla. ${fix}`,
      fixable: false,
    },
  ];
}
