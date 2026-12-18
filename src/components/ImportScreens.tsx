import { useRef, useState } from 'react';
import { FileSpreadsheet, Loader2, Upload } from 'lucide-react';
import { extractScreens, readSheetFile, type SheetScreens } from '../core/sheetImport';
import { findClient, newClient } from '../core/clients';
import { cleanCode, norm, type Client, type ClientFormat } from '../core/naming';
import { toast, upsertClient, useStore } from '../store';
import { Card } from './ui';

const NEW = '__new__';
const SKIP = '__skip__';

interface Group extends SheetScreens {
  target: string;
  newCode: string;
  open: boolean;
}

function guessClient(clients: Client[], g: SheetScreens): Client | undefined {
  const sheet = g.sheet.trim();
  const hint = g.screens.find((s) => s.clientHint)?.clientHint;
  return findClient(clients, sheet) ?? clients.find((c) => norm(sheet).includes(norm(c.code)) || norm(sheet).includes(norm(c.name))) ?? (hint ? findClient(clients, hint) : undefined);
}

/** Quita el nombre del cliente del comienzo de la pantalla ("DENTIVIP CALLE 72 …" → "CALLE 72 …"). */
function screenName(name: string, client: Client): string {
  for (const w of [client.code, client.name]) {
    const n = norm(w);
    if (norm(name).startsWith(`${n} `)) return name.slice(w.length).trim();
  }
  return name;
}

export function ImportScreens({ onImported }: { onImported?: (clientId: string) => void }) {
  const clients = useStore((s) => s.clients);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState('');
  const [groups, setGroups] = useState<Group[]>([]);

  const load = async (f: File) => {
    setBusy(true);
    try {
      const found = extractScreens(await readSheetFile(f));
      if (!found.length) toast('No encontré pantallas con medida (ANCHOxALTO) en el archivo.', 'warn');
      setFile(f.name);
      setGroups(
        found.map((g) => {
          const c = guessClient(clients, g);
          const hint = g.screens.find((s) => s.clientHint)?.clientHint;
          return { ...g, target: c?.id ?? NEW, newCode: cleanCode(c || /^(hoja|sheet)\s*\d*$/i.test(g.sheet.trim()) ? '' : g.sheet || hint || '').trim(), open: false };
        }),
      );
    } catch (err) {
      toast(`No se pudo leer ${f.name}: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const plan = (g: Group, client: Client | undefined) => {
    const res: { f: ClientFormat; status: 'nueva' | 'igual' | 'cambia'; before?: ClientFormat }[] = [];
    for (const s of g.screens) {
      const name = client ? screenName(s.name, client) : s.name;
      const cur = client?.formats.find((x) => norm(x.name) === norm(name));
      const f = { name, width: s.width, height: s.height, uses: cur?.uses ?? 0 };
      res.push({ f, status: !cur ? 'nueva' : cur.width === s.width && cur.height === s.height ? 'igual' : 'cambia', before: cur });
    }
    return res;
  };

  const importAll = () => {
    // Se trabaja sobre una copia para que varias hojas del mismo cliente se sumen entre sí.
    const work = new Map(clients.map((c) => [c.id, c]));
    const touched = new Set<string>();
    for (const g of groups) {
      if (g.target === SKIP) continue;
      let client = work.get(g.target);
      if (!client) {
        const code = cleanCode(g.newCode).trim();
        if (!code) {
          toast(`Escribe el código del cliente para la hoja "${g.sheet.trim()}".`, 'warn');
          return;
        }
        client = findClient([...work.values()], code) ?? newClient(code);
      }
      const formats = [...client.formats];
      for (const p of plan(g, client)) {
        const i = formats.findIndex((x) => norm(x.name) === norm(p.f.name));
        if (i < 0) formats.push(p.f);
        else formats[i] = { ...formats[i], width: p.f.width, height: p.f.height };
      }
      client = { ...client, formats, updatedAt: new Date().toISOString() };
      work.set(client.id, client);
      touched.add(client.id);
    }
    touched.forEach((id) => upsertClient(work.get(id)!));
    if (touched.size) {
      toast(`Pantallas importadas en ${touched.size} cliente(s).`, 'ok');
      setGroups([]);
      onImported?.([...touched].pop()!);
    }
  };

  const patch = (i: number, p: Partial<Group>) => setGroups((prev) => prev.map((g, j) => (j === i ? { ...g, ...p } : g)));

  return (
    <Card
      title="Importar pantallas desde Excel o CSV"
      icon={<FileSpreadsheet className="h-4 w-4 text-accent" />}
      actions={
        <button type="button" className="btn-ghost !py-1.5 text-xs" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} Elegir archivo
        </button>
      }
    >
      <input
        ref={input}
        type="file"
        accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void load(f);
        }}
      />
      {!groups.length ? (
        <p className="text-[11px] leading-relaxed text-slate-400">
          Sirve una parrilla o un listado: se leen los nombres de Broadsign con la medida (p. ej. <span className="font-mono text-slate-300">INS_BOG_Cliente_Tienda_LED 2X2 (512x512)</span>) o una tabla con columna <strong>RESOLUCIÓN</strong> y columnas de tienda / pantalla. Cada hoja se asigna a un cliente.
        </p>
      ) : (
        <div className="space-y-3">
          <p className="text-[11px] text-slate-400">
            {file}: {groups.length} hoja(s) con pantallas. Revisa a qué cliente va cada una.
          </p>
          {groups.map((g, i) => {
            const client = clients.find((c) => c.id === g.target);
            const p = plan(g, client);
            const counts = { nueva: p.filter((x) => x.status === 'nueva').length, cambia: p.filter((x) => x.status === 'cambia').length, igual: p.filter((x) => x.status === 'igual').length };
            return (
              <div key={g.sheet + i} className="rounded-xl border border-white/[0.06] bg-ink-950/40 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[12px] font-semibold text-slate-100">Hoja “{g.sheet.trim()}”</p>
                  <span className="chip !text-[10px]">{g.screens.length} pantalla(s)</span>
                  <select className="input !w-auto !py-1 text-xs" value={g.target} onChange={(e) => patch(i, { target: e.target.value })}>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        → {c.code}
                      </option>
                    ))}
                    <option value={NEW}>→ Cliente nuevo…</option>
                    <option value={SKIP}>No importar</option>
                  </select>
                  {g.target === NEW && <input className="input !w-48 !py-1 font-mono text-xs uppercase" placeholder="Código del cliente" value={g.newCode} onChange={(e) => patch(i, { newCode: cleanCode(e.target.value) })} />}
                  <button type="button" className="chip ml-auto hover:border-accent/50" onClick={() => patch(i, { open: !g.open })}>
                    {g.open ? 'Ocultar' : 'Ver'} pantallas
                  </button>
                </div>
                {g.target !== SKIP && (
                  <p className="mt-1 text-[11px] text-slate-400">
                    {counts.nueva} nueva(s){counts.cambia ? ` · ` : ''}
                    {counts.cambia ? <span className="text-amber-300">{counts.cambia} cambia(n) de medida</span> : ''} · {counts.igual} ya registrada(s)
                  </p>
                )}
                {g.open && (
                  <div className="mt-2 max-h-72 overflow-auto rounded-lg border border-white/[0.06]">
                    <table className="w-full text-left text-[11px]">
                      <tbody>
                        {p.map((x) => (
                          <tr key={x.f.name + x.f.width} className="border-t border-white/[0.04] first:border-0">
                            <td className="px-2 py-1 text-slate-200">{x.f.name}</td>
                            <td className="px-2 py-1 font-mono text-cyan-200">
                              {x.f.width}×{x.f.height}
                            </td>
                            <td className={`px-2 py-1 ${x.status === 'cambia' ? 'text-amber-300' : x.status === 'nueva' ? 'text-emerald-300' : 'text-slate-500'}`}>
                              {x.status === 'cambia' ? `antes ${x.before?.width}×${x.before?.height}` : x.status}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost !py-1.5 text-xs" onClick={() => setGroups([])}>
              Cancelar
            </button>
            <button type="button" className="btn-primary !py-1.5 text-xs" onClick={importAll}>
              <Upload className="h-3.5 w-3.5" /> Importar pantallas
            </button>
          </div>
        </div>
      )}
    </Card>
  );
}
