import type { QCIssue } from '../types';
import type { MediaInfo } from './mediaInfo';
import {
  buildName,
  clientKey,
  cleanText,
  norm,
  findScreenInText,
  formatDateEs,
  markingText,
  parseDateCode,
  parseName,
  isTakeover,
  requiredFpsFor,
  splitExt,
  splitScreen,
  withinTolerance,
  type Client,
  type ParsedName,
} from './naming';
import { clientsStartingWith, findClient } from './clients';

let n = 0;
const issue = (i: Omit<QCIssue, 'id'>): QCIssue => ({ id: `del-${++n}`, ...i });

export interface DeliveryCheck {
  parsed: ParsedName | null;
  client?: Client;
  screenName?: string;
  campaign?: string;
  issues: QCIssue[];
  /** Nombre correcto sugerido (si se puede construir). */
  suggestedName?: string;
  /** Takeover con (HH)/(VV): la marcación es la orientación y se conserva la medida real. */
  takeoverTag?: boolean;
}

const signed = (v: number) => (v > 0 ? `+${v}` : `${v}`);

/** Datos de la carpeta del ZIP (p. ej. "261218_BOSI_20% CON ADDI SOLO HOY"). */
export function parseFolder(folder: string | undefined): { dateCode: string; clientCode: string; campaign: string } | null {
  if (!folder) return null;
  const m = /^(\d{6})_([^_]+)_(.+)$/.exec(folder.trim());
  return m ? { dateCode: m[1], clientCode: m[2].toUpperCase(), campaign: m[3].trim() } : null;
}

/** Cliente que se reconoce en un nombre libre ("kfc promo.jpg", "Juan Valdez_navidad.mp4"). */
/** Nombre sin "CC" (centro comercial): "CIMENTO FONTANAR" y "CIMENTO CC FONTANAR" son el mismo cliente, sin aviso. */
const withoutCC = (s: string) => norm(s).replace(/\bC C\b/g, 'CC').split(' ').filter((w) => w !== 'CC').join(' ');

// El resultado solo depende del nombre y de la lista de clientes: se guarda por lista (se recalcula si la lista cambia).
const guessCache = new WeakMap<Client[], Map<string, Client | undefined>>();

export function guessClient(filename: string, clients: Client[]): Client | undefined {
  let m = guessCache.get(clients);
  if (!m) guessCache.set(clients, (m = new Map()));
  if (m.has(filename)) return m.get(filename);
  const c = guessClientRaw(filename, clients);
  m.set(filename, c);
  return c;
}

function guessClientRaw(filename: string, clients: Client[]): Client | undefined {
  const { base } = splitExt(filename.split('/').pop() ?? filename);
  const parts = base.split('_').map((p) => p.trim()).filter((p) => p && !/^\d+$/.test(p));
  for (const p of parts) {
    const c = findClient(clients, p);
    if (c) return c;
  }
  // Nombre incompleto ("ASOCIACION MEDICA" → ASOCIACION MEDICA ABC), si es el comienzo de un solo cliente.
  for (const p of parts) {
    const s = clientsStartingWith(clients, p);
    if (s.length === 1) return s[0];
  }
  // Palabras sueltas: primero las frases más largas (JUAN VALDEZ antes que JUAN).
  const words = base.split(/[\s_\-.]+/).filter((w) => w && !/^\d+$/.test(w));
  for (let n = Math.min(4, words.length); n >= 1; n--)
    for (let i = 0; i + n <= words.length; i++) {
      const phrase = words.slice(i, i + n).join(' ');
      if (phrase.length < 3) continue;
      const c = findClient(clients, phrase);
      if (c) return c;
    }
  // Con una letra de diferencia ("esentia" → ESENTTIA), en palabras de 5 letras o más.
  for (let n = Math.min(3, words.length); n >= 1; n--)
    for (let i = 0; i + n <= words.length; i++) {
      const k = clientKey(words.slice(i, i + n).join(' '));
      if (k.length < 5) continue;
      const c = clients.find((x) => [clientKey(x.code), clientKey(x.name)].some((ck) => ck.length >= 5 && ck[0] === k[0] && oneEdit(ck, k)));
      if (c) return c;
    }
  return undefined;
}

/** ¿Difieren en una sola letra (de más, de menos o cambiada)? */
function oneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** Ejemplo de nombre correcto con el cliente de la pieza (si se reconoce) y su medida real. */
function exampleName(filename: string, info: MediaInfo, clients: Client[], folderClient: string | undefined, today: Date): string {
  const { ext } = splitExt(filename.split('/').pop() ?? filename);
  const client = (folderClient ? findClient(clients, folderClient) : undefined) ?? guessClient(filename, clients);
  const w = info.width || 1920;
  const h = info.height || 1080;
  return buildName({ date: today, clientCode: client?.code ?? 'CLIENTE', description: 'PROMO', marking: markingText(w, h, client?.useHHVV ?? true, 0), ext: ext || (info.kind === 'video' ? 'mp4' : 'jpg') });
}

export function checkDelivery(
  filename: string,
  info: MediaInfo,
  clients: Client[],
  tolerance: number,
  folder?: string,
  today = new Date(),
): DeliveryCheck {
  const issues: QCIssue[] = [];
  const parsed = parseName(filename);
  const folderInfo = parseFolder(folder);
  const { ext, base } = splitExt(filename.split('/').pop() ?? filename);
  /** Nombre bien armado al que solo le falta la medida al final: AAMMDD_CLIENTE_DESCRIPCIÓN. */
  const noMark = parsed ? null : /^(\d{6})_([^_]+)_(.+)$/.exec(base.trim());

  // ---------- Estructura ----------
  if (!parsed && noMark) {
    issues.push(
      issue({
        severity: 'critical',
        category: 'nomenclatura',
        title: 'Falta la medida al final',
        detail: `El nombre debe terminar con la medida entre paréntesis: _(ANCHOxALTO), o (HH) para 1920×1080 y (VV) para 1080×1920. Usa el nombre sugerido.`,
        fixable: true,
      }),
    );
  } else if (!parsed) {
    issues.push(
      issue({
        severity: 'critical',
        category: 'nomenclatura',
        title: 'Nombre fuera de la nomenclatura',
        detail: `Debe ser AAMMDD_CLIENTE_DESCRIPCIÓN_(ANCHOxALTO), por ejemplo ${exampleName(filename, info, clients, folderInfo?.clientCode, today)}. Para 1920×1080 se puede marcar (HH) y para 1080×1920 (VV).`,
        fixable: true,
      }),
    );
  } else if (parsed.looseMarking) {
    issues.push(issue({ severity: 'warning', category: 'nomenclatura', title: 'Marcación sin paréntesis', detail: 'La medida debe ir entre paréntesis al final: _(ANCHOxALTO).', fixable: true }));
  }

  // ---------- Fecha ----------
  const dCode = parsed?.dateCode ?? noMark?.[1] ?? folderInfo?.dateCode;
  if (parsed) {
    if (!parsed.date) {
      issues.push(issue({ severity: 'critical', category: 'nomenclatura', title: 'Fecha inválida', detail: `"${parsed.dateCode}" no es una fecha AAMMDD válida (año, mes, día).`, fixable: true }));
    } else {
      const days = Math.round((parsed.date.getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86_400_000);
      const when = formatDateEs(parsed.date);
      if (Math.abs(days) > 45) {
        issues.push(issue({ severity: 'warning', category: 'nomenclatura', title: 'Fecha poco habitual', detail: `${parsed.dateCode} = ${when} (${days > 0 ? `dentro de ${days}` : `hace ${-days}`} días). Verifica que no sea un error de digitación.` }));
      } else if (days !== 0) {
        issues.push(issue({ severity: 'info', category: 'nomenclatura', title: 'Fecha de la pieza', detail: `${parsed.dateCode} = ${when}.` }));
      }
    }
    if (folderInfo && folderInfo.dateCode !== parsed.dateCode) {
      issues.push(issue({ severity: 'info', category: 'nomenclatura', title: 'Fecha distinta a la carpeta', detail: `La carpeta dice ${folderInfo.dateCode} y el archivo ${parsed.dateCode}.` }));
    }
  }

  // ---------- Cliente ----------
  const code = parsed?.clientCode ?? noMark?.[2].trim().toUpperCase() ?? folderInfo?.clientCode;
  const starts = code && !findClient(clients, code) ? clientsStartingWith(clients, code) : [];
  const client = code ? findClient(clients, code) ?? (starts.length === 1 ? starts[0] : undefined) : undefined;
  if (code && !client && starts.length > 1) {
    issues.push(issue({ severity: 'warning', category: 'nomenclatura', title: 'Cliente incompleto', detail: `"${code}" puede ser ${starts.slice(0, 4).map((c) => c.code).join(', ')}${starts.length > 4 ? '…' : ''}: escribe el nombre completo del cliente.` }));
  } else if (code && !client) {
    issues.push(issue({ severity: 'warning', category: 'nomenclatura', title: `Cliente "${code}" no registrado`, detail: 'Agrégalo en Clientes y pantallas para validar sus medidas y reglas (fps, duraciones).' }));
  } else if (client && code && code.trim().toUpperCase() !== client.code.toUpperCase() && withoutCC(code) !== withoutCC(client.code)) {
    issues.push(issue({ severity: 'warning', category: 'nomenclatura', title: starts.length === 1 ? 'Cliente incompleto' : 'Cliente escrito distinto', detail: starts.length === 1 ? `Dice "${code}" y el cliente es "${client.code}": falta parte del nombre. El nombre sugerido lo trae completo.` : `Dice "${code}" y el estándar es "${client.code}". Se reconoció, pero conviene unificar el nombre.`, fixable: true }));
  }

  // ---------- Pantalla / campaña ----------
  const formats = client?.formats ?? [];
  let campaign: string | undefined;
  let screenName: string | undefined;
  if (parsed) {
    const sp = splitScreen(parsed.description, formats);
    campaign = sp.campaign || parsed.description;
    screenName = sp.screen?.name;
    // Pantalla nueva: si la carpeta trae la campaña, el resto de la descripción es la pantalla.
    if (!screenName && folderInfo && norm(parsed.description).startsWith(`${norm(folderInfo.campaign)} `)) {
      campaign = folderInfo.campaign;
      screenName = cleanText(parsed.description.trim().slice(folderInfo.campaign.trim().length));
    }
  } else if (noMark) {
    // "TEMPORADA ESCOLAR 200×800": la medida suelta al final no es parte de la campaña (va en la marcación).
    const desc = noMark[3].trim().replace(/[\s_-]*\(?\s*\d{2,5}\s*[xX×]\s*\d{2,5}\s*\)?$/, '').trim() || noMark[3].trim();
    const sp = splitScreen(desc, formats);
    campaign = sp.campaign || desc;
    screenName = sp.screen?.name;
  } else {
    campaign = folderInfo?.campaign;
    screenName = findScreenInText(filename, formats)?.name;
  }
  const screen = screenName ? formats.find((f) => f.name === screenName) : undefined;

  // ---------- Medidas ----------
  const { width: w, height: h } = info;
  // Takeover marcado (HH)/(VV): la marcación indica la orientación y la pieza conserva su medida real.
  const tkTag = !!(parsed?.marked.tag && w && h && isTakeover(filename, w, h, tolerance, client?.code) && (w >= h) === (parsed.marked.tag === 'HH'));
  if (tkTag && parsed) {
    issues.push(issue({ severity: 'info', category: 'nomenclatura', title: `Takeover (${parsed.marked.tag})`, detail: `(${parsed.marked.tag}) indica la orientación ${parsed.marked.tag === 'HH' ? 'horizontal' : 'vertical'}; se conserva su medida ${w}×${h}.` }));
  }
  if (parsed && w && h && !tkTag) {
    const mw = parsed.marked.width;
    const mh = parsed.marked.height;
    const label = parsed.marked.tag ? `(${parsed.marked.tag}) = ${mw}×${mh}` : `${mw}×${mh}`;
    if (!withinTolerance(w, h, mw, mh, tolerance)) {
      issues.push(
        issue({
          severity: 'critical',
          category: 'nomenclatura',
          title: 'Medida real distinta a la marcada',
          detail: `Marcado ${label}, real ${w}×${h} (${signed(w - mw)} / ${signed(h - mh)} px). Tolerancia ±${tolerance} px.`,
          fixable: info.kind === 'image',
        }),
      );
    } else if (w !== mw || h !== mh) {
      issues.push(issue({ severity: 'info', category: 'nomenclatura', title: 'Medida dentro de la tolerancia', detail: `Marcado ${label}, real ${w}×${h} (${signed(w - mw)} / ${signed(h - mh)} px).`, fixable: true }));
    }
    if (screen && !withinTolerance(mw, mh, screen.width, screen.height, tolerance)) {
      issues.push(issue({ severity: 'warning', category: 'nomenclatura', title: `Medida distinta a la registrada para ${screen.name}`, detail: `${screen.name} está registrada como ${screen.width}×${screen.height} y el archivo está marcado ${mw}×${mh}.` }));
    }
    if (client && !screen && !formats.some((f) => withinTolerance(mw, mh, f.width, f.height, tolerance)) && formats.length) {
      const known = [...new Set(formats.map((f) => `${f.width}×${f.height}`))].join(', ');
      // ¿Otro cliente tiene esa medida? Suele ser que se eligió el cliente equivocado.
      const owners = clients.filter((c) => c !== client && c.formats.some((f) => withinTolerance(mw, mh, f.width, f.height, tolerance)));
      const isCommon = withinTolerance(mw, mh, 1920, 1080, tolerance) || withinTolerance(mw, mh, 1080, 1920, tolerance);
      const hint =
        owners.length && !isCommon
          ? ` Esa medida está registrada en ${owners.slice(0, 3).map((c) => c.code).join(', ')}${owners.length > 3 ? ' y otros' : ''}: revisa que el cliente elegido sea el correcto.`
          : ' Si es una pantalla nueva, se agrega al aprender o en Clientes y pantallas.';
      issues.push(issue({ severity: 'warning', category: 'nomenclatura', title: `Medida no registrada para ${client.code}`, detail: `${mw}×${mh} no está entre las medidas de ${client.code} (${known}).${hint}` }));
    }
  }

  // ---------- Reglas del cliente para video ----------
  if (info.kind === 'video') {
    const takeover = isTakeover(filename, info.width, info.height, tolerance, client?.code);
    const reqFps = requiredFpsFor(client, filename, info.width, info.height);
    if (reqFps) {
      if (info.fps === undefined) {
        issues.push(issue({ severity: 'warning', category: 'tecnico', title: 'No se pudieron verificar los fps', detail: `${takeover ? 'Los takeovers van' : `${client?.code} exige`} a ${reqFps} fps.` }));
      } else if (Math.abs(info.fps - reqFps) > 0.5) {
        issues.push(
          issue({
            severity: 'critical',
            category: 'tecnico',
            title: `Debe ir a ${reqFps} fps`,
            detail: `El video tiene ${info.fps} fps y ${takeover ? 'los takeovers van' : `${client?.code} exige`} a ${reqFps} fps${info.fps > reqFps ? ': más cuadros bajan el rendimiento del player' : ''}.`,
            fixable: true,
          }),
        );
      }
    }
    if (client?.durations.length && info.durationSec !== undefined) {
      const d = info.durationSec;
      const ok = client.durations.some((x) => Math.abs(x - d) <= 0.25);
      if (!ok) issues.push(issue({ severity: 'warning', category: 'contenido', title: 'Duración fuera de lo acordado', detail: `Dura ${d.toFixed(2)} s; ${client.code} usa ${client.durations.join(', ')} s.` }));
    }
  }

  // ---------- Nombre sugerido ----------
  let suggestedName: string | undefined;
  const date = dCode ? parseDateCode(dCode) : undefined;
  if (code && date && (campaign || screenName) && w && h) {
    const useHHVV = client?.useHHVV ?? true;
    const mark = tkTag && parsed?.marked.tag
      ? parsed.marked.tag
      : screen && withinTolerance(w, h, screen.width, screen.height, tolerance)
      ? markingText(screen.width, screen.height, useHHVV, 0)
      : parsed && withinTolerance(w, h, parsed.marked.width, parsed.marked.height, tolerance)
        ? markingText(parsed.marked.width, parsed.marked.height, useHHVV, 0)
        : markingText(w, h, useHHVV, tolerance);
    suggestedName = buildName({ date, clientCode: client?.code ?? code, description: campaign ?? '', screen: screenName, marking: mark, ext: ext || parsed?.ext || '' });
  }
  const nameIssues = issues.filter((i) => i.category === 'nomenclatura' && i.severity !== 'info');
  if (suggestedName && suggestedName !== filename && nameIssues.length) {
    issues.push(issue({ severity: 'info', category: 'nomenclatura', title: 'Nombre sugerido', detail: suggestedName }));
  }

  return { parsed, client, screenName, campaign, issues, suggestedName, takeoverTag: tkTag };
}
