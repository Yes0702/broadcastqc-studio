import { clientKey, norm, type Client, type ClientFormat } from './naming';
import NETWORK from './networkClients.json';

const KEY = 'bqc.clients.v1';
const TOL_KEY = 'bqc.tolerance.v1';

const now = () => new Date().toISOString();

/** Formatos solo con medida: 'HH' = 1920x1080, 'VV' = 1080x1920, o 'ANCHOxALTO'. */
function measures(...list: string[]): ClientFormat[] {
  return list.map((m) => {
    const t = m.trim().toUpperCase();
    if (t === 'HH') return { name: 'HH', width: 1920, height: 1080, uses: 1 };
    if (t === 'VV') return { name: 'VV', width: 1080, height: 1920, uses: 1 };
    const [w, h] = t.split('X').map(Number);
    return { name: `${w}x${h}`, width: w, height: h, uses: 1 };
  });
}

/** Cliente de ejemplo que solo tiene medidas. */
function measuresClient(code: string, name: string, list: string[], notes = ''): Client {
  return { id: `seed-${code.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name, code, durations: [], useHHVV: true, formats: measures(...list), campaigns: [], notes, uses: 0, updatedAt: now() };
}

/** Clientes de ejemplo: BOSI con las pantallas del ZIP de muestra, KFC (15 fps) y TIGO (LED, por completar). */
export const SEED_CLIENTS: Client[] = [
  {
    id: 'bosi',
    name: 'BOSI',
    code: 'BOSI',
    durations: [],
    useHHVV: true,
    formats: measures('1000x800', '960x768', '768x512', '1200x800', '800x800', '1153x769'),
    campaigns: ['20% CON ADDI SOLO HOY'],
    notes: 'Solo medidas de referencia (sin localidades). Tomadas de la entrega 261218.',
    uses: 1,
    updatedAt: now(),
  },
  {
    id: 'kfc',
    name: 'KFC',
    code: 'KFC',
    requiredFps: 15,
    durations: [],
    useHHVV: true,
    formats: [],
    campaigns: [],
    notes: 'Takeovers en distintas dimensiones. Los videos deben ir a 15 fps: con más cuadros el player pierde rendimiento.',
    uses: 0,
    updatedAt: now(),
  },
  {
    id: 'tigo',
    name: 'TIGO',
    code: 'TIGO',
    durations: [],
    useHHVV: true,
    formats: [],
    campaigns: [],
    notes: 'Pantallas LED de diferentes formatos: agrega cada pantalla con su medida.',
    uses: 0,
    updatedAt: now(),
  },
  {
    id: 'jv',
    name: 'JUAN VALDEZ',
    code: 'JV',
    durations: [],
    useHHVV: true,
    formats: [
      { name: 'HH', width: 1920, height: 1080, uses: 1 },
      { name: 'VV', width: 1080, height: 1920, uses: 1 },
      { name: 'MEDIA PANTALLA HH', width: 960, height: 1080, uses: 1 },
      { name: 'BANNER HORIZONTAL', width: 1920, height: 122, uses: 1 },
      { name: 'BANNER VERTICAL', width: 1080, height: 254, uses: 1 },
      { name: 'LED SIXTINA', width: 2489, height: 1067, uses: 1 },
    ],
    campaigns: [],
    notes: 'Menu boards por tienda (2X1 a 7X1, HH o VV). Frames P1, P2… = pantalla completa; P2.1/P2.2 = media pantalla 960x1080; Banner = 1920x122 en HH y 1080x254 en VV. En Broadsign aparece como "INS_Juan Valdez".',
    uses: 1,
    updatedAt: now(),
  },
  {
    id: 'colsubsidio',
    name: 'DROGUERÍAS COLSUBSIDIO',
    code: 'DROGUERIAS COLSUBSIDIO',
    durations: [],
    useHHVV: true,
    formats: [
      { name: 'CALLE 100 LED 2X2', width: 512, height: 512, uses: 1 },
      { name: 'CALLE 122 LED 3X2', width: 769, height: 512, uses: 1 },
      { name: 'CALLE 93 LED 2X2', width: 512, height: 512, uses: 1 },
      { name: 'COUNTRY LED 1.5X2', width: 384, height: 512, uses: 1 },
      { name: 'PLAZA DE LAS AMERICAS LED 1X2', width: 400, height: 800, uses: 1 },
      { name: 'SALITRE EXTERIOR LED 1X2', width: 256, height: 512, uses: 1 },
      { name: 'SALITRE INTERIOR LED 1X2', width: 400, height: 800, uses: 1 },
      { name: 'FONTANAR LED 2X2', width: 800, height: 800, uses: 1 },
      { name: 'CALLE 67 LED INTERIOR 1 1X1.50', width: 384, height: 576, uses: 1 },
      { name: 'CALLE 67 LED INTERIOR 2 1X1.50', width: 384, height: 576, uses: 1 },
      { name: 'CALLE 67 LED 2X2 FACHADA', width: 512, height: 512, uses: 1 },
      { name: 'CALLE 27 LED 2X2 FACHADA', width: 512, height: 512, uses: 1 },
      { name: 'RETIRO (1X2)', width: 400, height: 800, uses: 1 },
      { name: 'LA FLORA LED 2X2', width: 512, height: 512, uses: 1 },
      { name: 'LLANO GRANDE LED 2X2', width: 512, height: 512, uses: 1 },
      { name: 'ALMIRANTE COLON LED 1X2', width: 256, height: 512, uses: 1 },
      { name: 'CHIPICHAPE LED', width: 400, height: 800, uses: 1 },
      { name: 'PALMETTO LED', width: 400, height: 800, uses: 1 },
      { name: 'BULEVAR NIZA LED', width: 1000, height: 800, uses: 1 },
      { name: 'HAYUELOS LED', width: 400, height: 800, uses: 1 },
      { name: 'MALL PLAZA LED', width: 400, height: 800, uses: 1 },
      { name: 'CROSS BUSSINES LED', width: 512, height: 512, uses: 1 },
      { name: 'LLANO GRANDE LED', width: 400, height: 800, uses: 1 },
      { name: 'LLANO GRANDE PALMIRA LED', width: 400, height: 800, uses: 1 },
      { name: 'SANTAFE LED', width: 800, height: 800, uses: 1 },
      { name: 'PLAZA NIZA LED 2X2', width: 512, height: 512, uses: 1 },
      { name: 'TESORO LED', width: 400, height: 800, uses: 1 },
      { name: 'GRAN ESTACION LED', width: 400, height: 800, uses: 1 },
      { name: 'CENTRO MAYOR LED', width: 1000, height: 800, uses: 1 },
      { name: 'PLAZA CENTRAL LED', width: 1000, height: 800, uses: 1 },
      { name: 'QUINTA CAMACHO LED 1X2', width: 256, height: 512, uses: 1 },
      { name: 'NAO LED 1X2', width: 256, height: 512, uses: 1 },
      { name: 'MAZUREN LED INTERIOR 1X1.50', width: 384, height: 576, uses: 1 },
      { name: 'MAZUREN LED 2X2 FACHADA', width: 512, height: 512, uses: 1 },
      { name: 'USAQUEN LED 2X2 FACHADA', width: 512, height: 512, uses: 1 },
      { name: 'CABRERA LED 2X1.5 FACHADA', width: 512, height: 385, uses: 1 },
      { name: 'MERIDIANO LED 2X2', width: 512, height: 512, uses: 1 },
      { name: 'UNICENTRO LED', width: 1000, height: 800, uses: 1 },
    ],
    campaigns: [],
    notes: 'Pantallas LED por droguería. Medidas tomadas de la parrilla PARRILLA_DROGUERIA_COLSUBSIDIO_OK.xlsx. UNICENTRO es 1000x800 (LED 2.5X2), confirmado; una hoja de la parrilla lo traía como 400x800 por error.',
    uses: 1,
    updatedAt: now(),
  },
  {
    id: 'dentivip',
    name: 'DENTIVIP',
    code: 'DENTIVIP',
    durations: [],
    useHHVV: true,
    formats: [
      { name: 'CALLE 72 LED 5X2', width: 1280, height: 512, uses: 1 },
      { name: 'SOACHA LED 1X2', width: 256, height: 512, uses: 1 },
    ],
    campaigns: [],
    notes: 'Pantallas dentro de Droguerías Colsubsidio (en Broadsign: INS_BOG_Droguerias Colsubsidio_Dentivip_…).',
    uses: 1,
    updatedAt: now(),
  },
  measuresClient('AERIE', 'Aerie', ['1000x800', '960x768']),
  measuresClient('AIRPLANE', 'Airplane', ['VV']),
  measuresClient('AL CARBON ASADOS', 'Al Carbón Asados', ['HH']),
  measuresClient('ALEVILLA DECORACIONES', 'Alevilla Decoraciones', ['HH']),
  measuresClient('ALFA', 'ALFA', ['HH', 'VV', '600x1200', '768x384', '768x512', '3840x2160', '1024x640', '672x840', '1344x1008', '800x1000']),
  measuresClient('ALICO', 'Alico', ['HH', '400x600']),
  measuresClient('ALMA LUNA', 'Alma Luna', ['422x637'], 'En el nombre del archivo va ALMA LUNA (con espacio): el guion bajo separa las partes del nombre.'),
  measuresClient('ALPINA', 'Alpina', ['VV', '3412x1920']),
  measuresClient('AMERICAN EAGLE', 'American Eagle', ['1154x962', '770x1153', '1152x1344']),
  measuresClient('AMERICANINO', 'Americanino', ['VV', 'HH', '640x320', '3840x1080', '573x966', '256x640', '600x800', '384x256']),
  measuresClient('AMERIKAN CASH', 'Amerikan Cash', ['HH', 'VV']),
  measuresClient('ANAVA', 'ANAVA - Link Group', ['HH'], 'Link Group.'),
  measuresClient('ANDERCOL', 'Andercol', ['VV']),
  measuresClient('ATENEA', 'Atenea', ['384x770', '384x768', 'VV', '1154x962', '256x986', '256x768'], '384x770 y 384x768 están dentro de la tolerancia de ±5 px entre sí.'),
  measuresClient('ATLETICO NACIONAL', 'Atlético Nacional', ['HH', '512x576']),
  measuresClient('AVA', 'Ava', ['HH', 'VV']),
  measuresClient('AVIATUR', 'Aviatur', ['256x385']),
];

interface NetSeed {
  /** Nombre como aparece en Broadsign. */
  n: string;
  /** Código para el nombre del archivo. */
  c: string;
  /** Medidas: HH, VV o ANCHOxALTO. */
  m: string[];
  /** Pantallas por país. */
  p: Record<string, number>;
}

/**
 * Clientes de toda la red (Loop Snapshot de Broadsign, diciembre 2026): solo medidas y países.
 * Si el cliente ya existe, se le suman las medidas que no tenga y los países; no se borra nada.
 */
function mergeNetwork(list: Partial<Client>[]): void {
  for (const e of NETWORK as unknown as NetSeed[]) {
    const countries = Object.keys(e.p);
    const where = Object.entries(e.p)
      .map(([c, n]) => `${n} en ${c}`)
      .join(', ');
    const found = findClient(list as Client[], e.c) ?? findClient(list as Client[], e.n);
    if (found) {
      const formats = found.formats ?? [];
      const add = measures(...e.m).filter((m) => !formats.some((f) => f.width === m.width && f.height === m.height));
      found.formats = [...formats, ...add];
      found.countries = [...new Set([...(found.countries ?? []), ...countries])];
    } else {
      list.push({ ...measuresClient(e.c, e.n, e.m, `Red Broadsign: ${where} pantalla(s).`), id: `net-${e.c.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, countries });
    }
  }
}

/** Lista inicial: clientes de ejemplo + toda la red. */
function initialClients(): Client[] {
  const list: Partial<Client>[] = SEED_CLIENTS.map((c) => ({ ...c, formats: c.formats.map((f) => ({ ...f })) }));
  mergeNetwork(list);
  return list as Client[];
}

/** Sube este número al agregar clientes de ejemplo nuevos: se suman una sola vez a quien ya tenía la lista guardada. */
const SEED_VERSION = 5;
const SEED_KEY = 'bqc.clients.seed';
const FIX_KEY = 'bqc.clients.fix';

/** Correcciones puntuales de datos de ejemplo ya guardados (solo si siguen con el valor viejo). */
function applyFixes(list: Partial<Client>[]): boolean {
  const done = Number(localStorage.getItem(FIX_KEY) ?? 0);
  if (done >= 2) return false;
  let changed = false;
  // 2: BOSI queda solo con medidas de referencia (sin nombres de localidades).
  const bosi = list.find((c) => c.code?.toUpperCase() === 'BOSI');
  if (bosi?.formats?.some((f) => !/^(HH|VV|\d+x\d+)$/i.test(f.name))) {
    const byDims = new Map<string, ClientFormat>();
    for (const f of bosi.formats) {
      const k = `${f.width}x${f.height}`;
      const cur = byDims.get(k);
      if (cur) cur.uses += f.uses;
      else byDims.set(k, { name: f.width === 1920 && f.height === 1080 ? 'HH' : f.width === 1080 && f.height === 1920 ? 'VV' : k, width: f.width, height: f.height, uses: f.uses });
    }
    bosi.formats = [...byDims.values()];
    changed = true;
  }
  if (done >= 1) {
    localStorage.setItem(FIX_KEY, '2');
    return changed;
  }
  const col = list.find((c) => c.code?.toUpperCase() === 'DROGUERIAS COLSUBSIDIO');
  if (col?.formats) {
    const old = col.formats.find((f) => f.name === 'UNICENTRO LED' && f.width === 400 && f.height === 800);
    if (old) {
      old.width = 1000;
      old.height = 800;
      changed = true;
    }
    const dup = col.formats.findIndex((f) => f.name === 'UNICENTRO LED 2.5X2' && f.width === 1000 && f.height === 800);
    if (dup >= 0 && col.formats.some((f) => f.name === 'UNICENTRO LED')) {
      col.formats.splice(dup, 1);
      changed = true;
    }
    if (col.notes?.includes('Ojo: UNICENTRO')) {
      col.notes = col.notes.replace(/Ojo: UNICENTRO.*$/, 'UNICENTRO es 1000x800 (LED 2.5X2), confirmado; una hoja de la parrilla lo traía como 400x800 por error.');
      changed = true;
    }
  }
  localStorage.setItem(FIX_KEY, '2');
  return changed;
}

export function loadClients(): Client[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) {
      localStorage.setItem(SEED_KEY, String(SEED_VERSION));
      localStorage.setItem(FIX_KEY, '2');
      return initialClients();
    }
    const list = JSON.parse(raw) as Partial<Client>[];
    const seedDone = Number(localStorage.getItem(SEED_KEY) ?? 1);
    if (seedDone < SEED_VERSION) {
      for (const seed of SEED_CLIENTS) if (!list.some((c) => c.code?.toUpperCase() === seed.code)) list.push(seed);
      if (seedDone < 5) mergeNetwork(list);
      localStorage.setItem(SEED_KEY, String(SEED_VERSION));
      localStorage.setItem(KEY, JSON.stringify(list));
    }
    if (applyFixes(list)) localStorage.setItem(KEY, JSON.stringify(list));
    return list.map((c) => ({
      id: c.id ?? `c-${Math.random().toString(36).slice(2)}`,
      name: c.name ?? c.code ?? 'Cliente',
      code: c.code ?? 'CLIENTE',
      requiredFps: c.requiredFps,
      durations: c.durations ?? [],
      useHHVV: c.useHHVV ?? true,
      formats: c.formats ?? [],
      campaigns: c.campaigns ?? [],
      notes: c.notes ?? '',
      countries: c.countries,
      uses: c.uses ?? 0,
      updatedAt: c.updatedAt ?? now(),
    }));
  } catch {
    return initialClients();
  }
}

export function saveClients(list: Client[]): void {
  localStorage.setItem(KEY, JSON.stringify(list));
}

export function loadTolerance(): number {
  const v = Number(localStorage.getItem(TOL_KEY));
  return Number.isFinite(v) && v > 0 ? v : 5;
}

export function saveTolerance(v: number): void {
  localStorage.setItem(TOL_KEY, String(v));
}

export function newClient(code: string, name?: string): Client {
  const c = code.toUpperCase();
  return {
    id: `c-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: name || c,
    code: c,
    durations: [],
    useHHVV: true,
    formats: [],
    campaigns: [],
    notes: '',
    uses: 0,
    updatedAt: now(),
  };
}

export function findClient(list: Client[], code: string): Client | undefined {
  const c = code.trim().toUpperCase();
  const n = norm(code);
  // El código (JV) o el nombre comercial (JUAN VALDEZ) identifican al cliente.
  const k = clientKey(code);
  return list.find((x) => x.code.toUpperCase() === c) ?? list.find((x) => norm(x.name) === n) ?? list.find((x) => clientKey(x.code) === k || clientKey(x.name) === k);
}
