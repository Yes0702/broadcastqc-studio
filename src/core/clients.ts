import { clientKey, norm, type Client, type ClientFormat } from './naming';
import { COLOMBIA_CODE, COUNTRY_NAMES, SPLIT_BY_COUNTRY } from './countries';
import NETWORK from './networkClients.json';
import TAKEOVER_CLIENTS from './takeoverClients.json';
import { isRealScreenMeasure, TAKEOVER_FORMATS } from './takeovers';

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

/**
 * Takeovers de KFC (Broadsign, bundles de Martes Loco CO y EC, dic. 2026). Varios comparten medida:
 * el lienzo es una cuadrícula de splitters (bloques 2×2) y las posiciones sin pantalla van en negro.
 * 3x1 VV y 4x1 VV miden 1080x1920, igual que una pantalla VV: se reconocen por el nombre (_3x1_VV).
 */
export const KFC_TAKEOVERS: ClientFormat[] = TAKEOVER_FORMATS.map((t) => ({ name: t.name, width: t.width, height: t.height, uses: 0 }));

/** Suma los takeovers a KFC; una medida suelta igual (p. ej. "4320x3840") toma el nombre del takeover. */
function addKfcTakeovers(c: Partial<Client> | undefined): boolean {
  if (!c) return false;
  const formats = c.formats ?? [];
  let changed = false;
  for (const t of KFC_TAKEOVERS) {
    if (formats.some((f) => f.name === t.name)) continue;
    const same = formats.find((f) => f.width === t.width && f.height === t.height && /^(\d+x\d+)$/i.test(f.name));
    if (same) same.name = t.name;
    else formats.push({ ...t });
    changed = true;
  }
  c.formats = formats;
  return changed;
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
    notes: '',
    uses: 1,
    updatedAt: now(),
  },
  {
    id: 'kfc',
    name: 'KFC',
    code: 'KFC',
    requiredFps: 15,
    fpsOnlyTakeover: true,
    durations: [],
    useHHVV: true,
    formats: KFC_TAKEOVERS.map((f) => ({ ...f })),
    campaigns: [],
    notes: 'Menús con pantallas HH y VV (videos o estáticos) y LED/videowall hasta 4K, en Colombia y Ecuador. Los takeovers (el arte que cubre todas las pantallas del menú: 2X1 a 8X1, horizontal o vertical) van a 15 fps.',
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
    formats: measures('512x512', '769x512', '384x512', '400x800', '256x512', '800x800', '384x576', '1000x800', '512x385'),
    campaigns: [],
    notes: '',
    uses: 1,
    updatedAt: now(),
  },
  {
    id: 'dentivip',
    name: 'DENTIVIP',
    code: 'DENTIVIP',
    durations: [],
    useHHVV: true,
    formats: measures('1280x512', '256x512'),
    campaigns: [],
    notes: '',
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
  { ...measuresClient('FUNDACION UNIVERSITARIA MARIA CANO', 'Fundación Universitaria María Cano', ['1417x888', '1080x1440']), requiredFps: 29.97 },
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
 * Clientes de toda la red (Loop Snapshot de Broadsign, diciembre 2026, revisado pantalla por pantalla; las pantallas sin medida cuentan como HH): solo medidas y países.
 * Si el cliente ya existe, se le suman las medidas que no tenga y los países; no se borra nada.
 */
function mergeNetwork(list: Partial<Client>[]): void {
  for (const e of NETWORK as unknown as NetSeed[]) {
    const countries = Object.keys(e.p);
    const found = findClient(list as Client[], e.c) ?? findClient(list as Client[], e.n);
    if (found) {
      const formats = found.formats ?? [];
      const add = measures(...e.m).filter((m) => !formats.some((f) => f.width === m.width && f.height === m.height));
      found.formats = [...formats, ...add];
      found.countries = [...new Set([...(found.countries ?? []), ...countries])];
    } else {
      list.push({ ...measuresClient(e.c, e.n, e.m, ''), id: `net-${e.c.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, countries });
    }
  }
}

/**
 * Clientes con menús 2x1 … 8x1 en Broadsign: se les suman las medidas de takeover que caben en sus menús
 * (las mismas de KFC). Si ya tienen esa medida, no se toca.
 */
function addNetworkTakeovers(list: Partial<Client>[]): boolean {
  let changed = false;
  for (const [code, kinds] of Object.entries(TAKEOVER_CLIENTS.menus as Record<string, string[]>)) {
    const c = findClient(list as Client[], code);
    if (!c) continue;
    const formats = c.formats ?? [];
    for (const t of TAKEOVER_FORMATS) {
      if (!t.kinds.some((k) => kinds.includes(k))) continue;
      if (isRealScreenMeasure(code, t.width, t.height)) continue;
      if (formats.some((f) => f.name === t.name)) continue;
      const same = formats.find((f) => f.width === t.width && f.height === t.height);
      if (same) {
        // Una medida suelta igual ("3412x1920") toma el nombre del takeover; un nombre puesto a mano se respeta.
        if (/^(\d+x\d+)$/i.test(same.name)) {
          same.name = t.name;
          changed = true;
        }
        continue;
      }
      formats.push({ name: t.name, width: t.width, height: t.height, uses: 0 });
      changed = true;
    }
    c.formats = formats;
  }
  return changed;
}

/** Deshace takeovers puestos de más (videowalls y LED no son menús de takeover): la medida vuelve a ser "ANCHOxALTO". */
function undoWrongTakeovers(list: Partial<Client>[]): boolean {
  const names = new Set(TAKEOVER_FORMATS.map((t) => t.name));
  const menus = TAKEOVER_CLIENTS.menus as Record<string, string[]>;
  let changed = false;
  for (const c of list) {
    if (!c.formats || c.code?.toUpperCase() === 'KFC') continue;
    const code = Object.keys(menus).find((k) => findClient([c as Client], k));
    const kinds = code ? menus[code] : [];
    const keep = c.formats.filter((f) => {
      const t = TAKEOVER_FORMATS.find((x) => x.name === f.name);
      if (!t || !names.has(f.name)) return true;
      if (t.kinds.some((k) => kinds.includes(k)) && !isRealScreenMeasure(c.code, t.width, t.height)) return true;
      changed = true;
      if (f.uses > 0) {
        f.name = `${f.width}x${f.height}`;
        return true;
      }
      return false;
    });
    c.formats = keep;
  }
  return changed;
}

/** Lista inicial: clientes de ejemplo + toda la red. */
function initialClients(): Client[] {
  const list: Partial<Client>[] = SEED_CLIENTS.map((c) => ({ ...c, formats: c.formats.map((f) => ({ ...f })) }));
  mergeNetwork(list);
  addNetworkTakeovers(list);
  splitByCountry(list);
  return list as Client[];
}

/**
 * Separa por país los clientes de SPLIT_BY_COUNTRY: el de siempre queda para Colombia ("KFC") y se crean
 * "KFC EC" y "KFC CL" con sus mismas reglas (fps, takeovers, HH/VV) y medidas. No se borra ninguna medida.
 */
function splitByCountry(list: Partial<Client>[]): boolean {
  let changed = false;
  for (const [code, others] of Object.entries(SPLIT_BY_COUNTRY)) {
    const co = COLOMBIA_CODE[code];
    const coCode = co ? `${code} ${co}` : code;
    const base = list.find((c) => c.code?.toUpperCase() === code) ?? list.find((c) => c.code?.toUpperCase() === coCode);
    if (!base) continue;
    const baseName = (base.name ?? code).replace(/\s+Colombia$/i, '');
    for (const cc of others) {
      const newCode = `${code} ${cc}`;
      if (list.some((c) => c.code?.toUpperCase() === newCode)) continue;
      list.push({
        id: `${code.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${cc.toLowerCase()}`,
        name: `${baseName} ${COUNTRY_NAMES[cc]}`,
        code: newCode,
        country: cc,
        countries: [COUNTRY_NAMES[cc]],
        requiredFps: base.requiredFps,
        fpsOnlyTakeover: base.fpsOnlyTakeover,
        isMall: base.isMall,
        durations: [...(base.durations ?? [])],
        useHHVV: base.useHHVV ?? true,
        formats: (base.formats ?? []).map((f) => ({ ...f, uses: 0 })),
        campaigns: [],
        notes: `${code} en ${COUNTRY_NAMES[cc]}: en el nombre del archivo va "${newCode}". ${base.notes ?? ''}`.trim(),
        uses: 0,
        updatedAt: now(),
      });
      changed = true;
    }
    if (co === false) {
      // Sin cliente en Colombia: sus medidas pasan a los de cada país (sin repetir) y el general se quita.
      for (const cc of others) {
        const to = list.find((c) => c.code?.toUpperCase() === `${code} ${cc}`);
        if (!to) continue;
        const formats = to.formats ?? [];
        for (const f of base.formats ?? []) if (!formats.some((g) => g.width === f.width && g.height === f.height)) formats.push({ ...f, uses: 0 });
        to.formats = formats;
      }
      list.splice(list.indexOf(base), 1);
      changed = true;
    } else {
      if (base.code?.toUpperCase() !== coCode) {
        base.code = coCode;
        base.name = `${baseName} Colombia`;
        changed = true;
      }
      if (base.country !== 'CO') {
        base.country = 'CO';
        base.countries = ['Colombia'];
        changed = true;
      }
    }
  }
  return changed;
}

/** Sube este número al agregar clientes de ejemplo nuevos: se suman una sola vez a quien ya tenía la lista guardada. */
const SEED_VERSION = 11;
const SEED_KEY = 'bqc.clients.seed';
const FIX_KEY = 'bqc.clients.fix';

/** Deja un cliente solo con medidas: una por ANCHOxALTO (1920x1080 = HH, 1080x1920 = VV), sumando los usos. */
function toMeasuresOnly(c: Partial<Client> | undefined): boolean {
  if (!c?.formats?.some((f) => !/^(HH|VV|\d+x\d+)$/i.test(f.name))) return false;
  const byDims = new Map<string, ClientFormat>();
  for (const f of c.formats) {
    const k = `${f.width}x${f.height}`;
    const cur = byDims.get(k);
    if (cur) cur.uses += f.uses;
    else byDims.set(k, { name: f.width === 1920 && f.height === 1080 ? 'HH' : f.width === 1080 && f.height === 1920 ? 'VV' : k, width: f.width, height: f.height, uses: f.uses });
  }
  c.formats = [...byDims.values()];
  return true;
}

const FIX_VERSION = 15;

/** Cliente mal escrito → cliente correcto. */
const DUPLICATES: Record<string, string> = {
  'BERSLER ESTACION CENTRAL 2': 'BRESLER',
  TROPIBURGER: 'TROPIBURGUER',
  DAVIENDA: 'DAVIVIENDA',
  'BOG COLSUBSIDIO': 'COLSUBSIDIO',
  'CC NUESTRO BOGOTA': 'NUESTROBOGOTA',
  'EL GRAN POLLO': 'GRAN POLLO',
  'SAN FRANCISCO PLAZA DEL NORTE': 'SAN FRANCISCO PLAZA NORTE',
  SINERGIACONSTRUCTORA: 'SINERGIA CONSTRUCTORES',
};

/** Correcciones puntuales de datos de ejemplo ya guardados (solo si siguen con el valor viejo). */
function applyFixes(list: Partial<Client>[]): boolean {
  const done = Number(localStorage.getItem(FIX_KEY) ?? 0);
  if (done >= FIX_VERSION) return false;
  let changed = false;
  const byCode = (code: string) => list.find((c) => c.code?.toUpperCase() === code);
  // 1: UNICENTRO de Droguerías Colsubsidio es 1000x800 (no 400x800).
  const col = byCode('DROGUERIAS COLSUBSIDIO');
  if (done < 1 && col?.formats) {
    const old = col.formats.find((f) => f.name === 'UNICENTRO LED' && f.width === 400 && f.height === 800);
    if (old) {
      old.width = 1000;
      old.height = 800;
      changed = true;
    }
  }
  // 2: BOSI solo con medidas. 3: Droguerías Colsubsidio y Dentivip también (sin nombres de tiendas).
  if (done < 2 && toMeasuresOnly(byCode('BOSI'))) changed = true;
  for (const code of ['DROGUERIAS COLSUBSIDIO', 'DENTIVIP']) {
    const c = byCode(code);
    if (toMeasuresOnly(c)) {
      if (c?.notes && !c.notes.startsWith('Solo medidas')) c.notes = `Solo medidas, sin nombres de tiendas. ${c.notes}`;
      changed = true;
    }
  }
  // 4: sin notas de historial (parrilla, entrega de origen, red Broadsign) y sin campañas guardadas.
  for (const c of list) {
    if (c.campaigns?.length) {
      c.campaigns = [];
      changed = true;
    }
    const code = c.code?.toUpperCase() ?? '';
    if (c.notes && ((['BOSI', 'DROGUERIAS COLSUBSIDIO', 'DENTIVIP'].includes(code) && /parrilla|Tomadas de la entrega|Solo medidas|Pantallas LED por droguer|Pantallas dentro de Droguer/i.test(c.notes)) || /^(Red|Desde) Broadsign:/.test(c.notes))) {
      c.notes = '';
      changed = true;
    }
  }
  // 5: KFC exige 15 fps solo en takeovers (2X1 … 8X1), no en los menús ni en las LED.
  const kfc = byCode('KFC');
  if (done < 5 && kfc && kfc.fpsOnlyTakeover === undefined) {
    kfc.fpsOnlyTakeover = true;
    if (!kfc.notes || kfc.notes.startsWith('Takeovers en distintas dimensiones')) {
      kfc.notes = 'Menús con pantallas HH y VV (videos o estáticos) y LED/videowall hasta 4K, en Colombia y Ecuador. Los takeovers (el arte que cubre todas las pantallas del menú: 2X1 a 8X1, horizontal o vertical) van a 15 fps.';
    }
    changed = true;
  }
  // 6: "INSTFUNDACION UNIVERSITARIA MARIA CANO" (INST_ es el prefijo de Broadsign) pasa a ser FUNDACION UNIVERSITARIA MARIA CANO.
  const inst = byCode('INSTFUNDACION UNIVERSITARIA MARIA CANO');
  if (done < 6 && inst) {
    const target = byCode('FUNDACION UNIVERSITARIA MARIA CANO');
    if (target && target !== inst) {
      const formats = target.formats ?? [];
      for (const f of inst.formats ?? []) if (!formats.some((x) => x.width === f.width && x.height === f.height)) formats.push(f);
      target.formats = formats;
      target.requiredFps = target.requiredFps ?? inst.requiredFps;
      target.uses = (target.uses ?? 0) + (inst.uses ?? 0);
      list.splice(list.indexOf(inst), 1);
    } else {
      inst.code = 'FUNDACION UNIVERSITARIA MARIA CANO';
      inst.name = 'Fundación Universitaria María Cano';
    }
    changed = true;
  }
  // 7: medidas de los takeovers de KFC.
  if (done < 7 && addKfcTakeovers(byCode('KFC'))) changed = true;
  // 8: medidas de takeover para todo cliente con menús 2x1 … 8x1 (p. ej. ALPINA 3x1 HH → 3412x1920).
  if (done < 8 && addNetworkTakeovers(list)) changed = true;
  // 9: los videowalls y LED (p. ej. Banco Falabella VW 2x1 3840x1080) no son menús de takeover.
  if (done < 9 && undoWrongTakeovers(list)) changed = true;
  // 10–11: clientes duplicados por nombres mal escritos en Broadsign: se unen (medidas sumadas) en el correcto.
  if (done < 11) {
    for (const [bad, good] of Object.entries(DUPLICATES)) {
      const i = list.findIndex((c) => c.code?.toUpperCase() === bad);
      if (i < 0) continue;
      const from = list[i];
      const to = byCode(good);
      if (to) {
        const formats = to.formats ?? [];
        for (const f of from.formats ?? []) if (!formats.some((g) => g.width === f.width && g.height === f.height)) formats.push(f);
        to.formats = formats;
        to.countries = [...new Set([...(to.countries ?? []), ...(from.countries ?? [])])];
        list.splice(i, 1);
      } else {
        from.code = good;
      }
      changed = true;
    }
  }
  // 12: KFC separado por país: KFC (Colombia), KFC EC (Ecuador) y KFC CL (Chile).
  // 13: también FORD, OXXO, TOYOTA, SODIMAC, MEDIPIEL, JV (Juan Valdez) y TOTTO.
  // 14: SODIMAC solo CL y PE; TENNIS COL y TENNIS EC.
  // 15: WENDYS CL y CHINA WOK CL (solo Chile).
  if (done < 15 && splitByCountry(list)) changed = true;
  localStorage.setItem(FIX_KEY, String(FIX_VERSION));
  return changed;
}

export function loadClients(): Client[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) {
      localStorage.setItem(SEED_KEY, String(SEED_VERSION));
      localStorage.setItem(FIX_KEY, String(FIX_VERSION));
      return initialClients();
    }
    const list = JSON.parse(raw) as Partial<Client>[];
    const seedDone = Number(localStorage.getItem(SEED_KEY) ?? 1);
    if (seedDone < SEED_VERSION) {
      for (const seed of SEED_CLIENTS) if (!list.some((c) => c.code?.toUpperCase() === seed.code)) list.push(seed);
      // 7: red revisada pantalla por pantalla (las sin medida cuentan como HH): suma medidas y clientes nuevos.
      // 8: loop del 22 dic 2026 (medidas de los displays sin marcación tomadas de sus artes).
      // 9: barrido de los dos loops: medidas de 2 cifras (696x87), con * (1152*768), dobles (física y contenido) y pantallas de prueba con cliente.
      // 10: parrilla de Crystal: las pantallas de Baby Fresh, Punto Blanco y GEF quedan en su marca (antes en CRYSTAL).
      // 11: displays FHD = 1920x1080 y nombres que terminan en HH.
      if (seedDone < 11) mergeNetwork(list);
      localStorage.setItem(SEED_KEY, String(SEED_VERSION));
      localStorage.setItem(KEY, JSON.stringify(list));
    }
    if (applyFixes(list)) localStorage.setItem(KEY, JSON.stringify(list));
    return list.map((c) => ({
      id: c.id ?? `c-${Math.random().toString(36).slice(2)}`,
      name: c.name ?? c.code ?? 'Cliente',
      code: c.code ?? 'CLIENTE',
      requiredFps: c.requiredFps,
      fpsOnlyTakeover: c.fpsOnlyTakeover,
      isMall: c.isMall,
      durations: c.durations ?? [],
      useHHVV: c.useHHVV ?? true,
      formats: c.formats ?? [],
      campaigns: c.campaigns ?? [],
      notes: c.notes ?? '',
      countries: c.countries,
      country: c.country,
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

/**
 * Nombre incompleto: "ASOCIACION MEDICA" es el comienzo de un solo cliente (ASOCIACION MEDICA ABC).
 * Si lo es de varios, no se elige ninguno (se devuelven los candidatos).
 */
export function clientsStartingWith(list: Client[], code: string): Client[] {
  const k = clientKey(code);
  if (k.length < 6) return [];
  return list.filter((x) => [clientKey(x.code), clientKey(x.name)].some((ck) => ck.length > k.length && ck.startsWith(k)));
}

export function findClient(list: Client[], code: string): Client | undefined {
  const raw = code.trim().toUpperCase();
  // Un arte con el nombre mal escrito ("TROPIBURGER") encuentra al cliente correcto.
  const c = DUPLICATES[raw] ?? raw;
  if (c !== raw) code = c;
  const n = norm(code);
  // El código (JV) o el nombre comercial (JUAN VALDEZ) identifican al cliente.
  const k = clientKey(code);
  return list.find((x) => x.code.toUpperCase() === c) ?? list.find((x) => norm(x.name) === n) ?? list.find((x) => clientKey(x.code) === k || clientKey(x.name) === k);
}
