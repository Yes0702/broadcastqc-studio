/**
 * Clientes divididos por país: el código del archivo lleva el país ("KFC EC", "KFC CL"); Colombia queda sin sufijo ("KFC").
 * Cada uno ve solo las pantallas de su país en Broadsign.
 */
export const COUNTRY_NAMES: Record<string, string> = {
  CO: 'Colombia',
  EC: 'Ecuador',
  CL: 'Chile',
  MX: 'México',
  PE: 'Perú',
  CR: 'Costa Rica',
};

/** Clientes que se separan por país (además de Colombia, que conserva el código sin sufijo). */
export const SPLIT_BY_COUNTRY: Record<string, string[]> = {
  KFC: ['EC', 'CL'],
  FORD: ['MX', 'PE', 'EC'],
  OXXO: ['PE', 'MX', 'CL'],
  TOYOTA: ['MX'],
  SODIMAC: ['CL', 'PE'],
  MEDIPIEL: ['CR', 'EC'],
  JV: ['EC'],
  TOTTO: ['EC'],
  TENNIS: ['EC'],
  WENDYS: ['CL'],
  'CHINA WOK': ['CL'],
};

/**
 * Cómo queda Colombia: sin sufijo (lo normal, "KFC"), con sufijo propio ("TENNIS COL") o sin cliente
 * (SODIMAC solo tiene pantallas en Chile y Perú: quedan SODIMAC CL y SODIMAC PE).
 */
export const COLOMBIA_CODE: Record<string, string | false> = {
  TENNIS: 'COL',
  SODIMAC: false,
  WENDYS: false,
  'CHINA WOK': false,
};

/** Nombre con que aparecen en Broadsign los que usan otro código (Juan Valdez = JV). */
export const SPLIT_ALIASES: Record<string, string> = {
  'JUAN VALDEZ': 'JV',
};

/** "KFC EC" → { base: "KFC", country: "EC" }. Un código sin sufijo de país devuelve country undefined. */
export function splitCode(code: string): { base: string; country?: string } {
  const m = /^(.+?)\s+(COL|CO|EC|CL|MX|PE|CR)$/i.exec(code.trim());
  if (m && SPLIT_BY_COUNTRY[m[1].toUpperCase()]) return { base: m[1].toUpperCase(), country: m[2].toUpperCase() === 'COL' ? 'CO' : m[2].toUpperCase() };
  const up = code.trim().toUpperCase();
  return SPLIT_BY_COUNTRY[up] ? { base: up, country: 'CO' } : { base: up };
}

/** ¿Son la misma marca (p. ej. KFC y KFC EC)? Así no se alertan entre sí como "otro cliente". */
export function sameBrand(a: string, b: string): boolean {
  return splitCode(a).base === splitCode(b).base;
}
