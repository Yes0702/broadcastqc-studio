import type { Client } from './naming';

const KEY = 'bqc.clients.v1';
const TOL_KEY = 'bqc.tolerance.v1';

const now = () => new Date().toISOString();

/** Clientes de ejemplo: BOSI con las pantallas del ZIP de muestra, KFC (15 fps) y TIGO (LED, por completar). */
export const SEED_CLIENTS: Client[] = [
  {
    id: 'bosi',
    name: 'BOSI',
    code: 'BOSI',
    durations: [],
    useHHVV: true,
    formats: [
      { name: 'LA 10', width: 768, height: 512, uses: 1 },
      { name: 'TESORO', width: 1000, height: 800, uses: 1 },
      { name: 'CHIPICHAPE', width: 1000, height: 800, uses: 1 },
      { name: 'VILLAVICENCIO', width: 960, height: 768, uses: 1 },
      { name: 'VIVA ENVIGADO', width: 1200, height: 800, uses: 1 },
      { name: 'PARQUE ARBOLEDA', width: 800, height: 800, uses: 1 },
      { name: 'SANTA FE', width: 1153, height: 769, uses: 1 },
    ],
    campaigns: ['20% CON ADDI SOLO HOY'],
    notes: 'Medidas tomadas de la entrega 261218.',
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
];

export function loadClients(): Client[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return SEED_CLIENTS;
    const list = JSON.parse(raw) as Partial<Client>[];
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
      uses: c.uses ?? 0,
      updatedAt: c.updatedAt ?? now(),
    }));
  } catch {
    return SEED_CLIENTS;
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
  return list.find((x) => x.code.toUpperCase() === c);
}
