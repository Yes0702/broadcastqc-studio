import { useMemo, useRef, useState } from 'react';
import { ChevronDown, Plus, Search, UserPlus } from 'lucide-react';
import type { Client } from '../core/naming';
import { cleanCode, norm } from '../core/naming';
import { newClient, findClient } from '../core/clients';
import { toast, upsertClient, useStore } from '../store';

/** Orden de búsqueda: primero los que empiezan por lo escrito, luego los que tienen una palabra que empieza así, luego el resto que lo contiene. */
export function rankClients(clients: Client[], query: string): Client[] {
  const q = norm(query);
  if (!q) return [...clients].sort((a, b) => b.uses - a.uses || a.code.localeCompare(b.code));
  const score = (c: Client) => {
    const code = norm(c.code);
    const name = norm(c.name);
    if (code.startsWith(q) || name.startsWith(q)) return 0;
    if (` ${code} ${name}`.includes(` ${q}`)) return 1;
    if (code.includes(q) || name.includes(q)) return 2;
    return 9;
  };
  return clients
    .map((c) => ({ c, s: score(c) }))
    .filter((x) => x.s < 9)
    .sort((a, b) => a.s - b.s || a.c.code.localeCompare(b.c.code))
    .map((x) => x.c);
}

/** Selector de cliente con buscador y alta rápida de un cliente nuevo. */
export function ClientPicker({ value, onChange }: { value?: string; onChange: (id: string) => void }) {
  const clients = useStore((s) => s.clients);
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [fps, setFps] = useState('');

  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const selected = clients.find((c) => c.id === value);
  const matches = useMemo(() => rankClients(clients, query), [clients, query]);

  const inputRef = useRef<HTMLInputElement>(null);
  const pick = (c: Client) => {
    onChange(c.id);
    setQuery('');
    setOpen(false);
    // Suelta el buscador: así lo que se escriba después (la descripción) nunca cae aquí.
    inputRef.current?.blur();
  };
  const openSearch = (el: HTMLInputElement) => {
    setOpen(true);
    setQuery('');
    setActive(0);
    el.select();
  };
  const move = (d: number) => {
    const n = Math.max(0, Math.min(matches.length - 1, active + d));
    setActive(n);
    listRef.current?.children[n]?.scrollIntoView({ block: 'nearest' });
  };

  const create = () => {
    const c = cleanCode(code).trim();
    if (!c) return toast('Escribe el código del cliente (p. ej. KFC).', 'warn');
    if (findClient(clients, c)) return toast(`El cliente ${c} ya existe.`, 'warn');
    const client: Client = { ...newClient(c, name.trim() || c), requiredFps: fps ? +fps : undefined };
    upsertClient(client);
    onChange(client.id);
    setAdding(false);
    setCode('');
    setName('');
    setFps('');
    toast(`Cliente ${c} creado. Sus pantallas y campañas se irán aprendiendo con cada entrega.`, 'ok');
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            ref={inputRef}
            className="input !pl-9 !pr-8"
            role="combobox"
            aria-expanded={open}
            aria-label="Buscar cliente"
            placeholder={selected ? `${selected.code}${selected.name !== selected.code ? ` · ${selected.name}` : ''}` : `Busca el cliente (${clients.length})…`}
            value={open ? query : selected ? `${selected.code}${selected.name !== selected.code ? ` · ${selected.name}` : ''}${selected.requiredFps ? ` · ${selected.requiredFps} fps${selected.fpsOnlyTakeover ? ' takeover' : ''}` : ''}` : query}
            onFocus={(e) => openSearch(e.currentTarget)}
            onClick={(e) => {
              if (!open) openSearch(e.currentTarget);
            }}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onChange={(e) => {
              // Si la lista estaba cerrada, lo escrito empieza una búsqueda nueva (no se pega al nombre del cliente elegido).
              const v = e.target.value;
              setQuery(open ? v : (e.nativeEvent as InputEvent).data ?? '');
              setOpen(true);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                move(1);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                move(-1);
              } else if (e.key === 'Enter' && query.trim() && matches[active]) {
                // Solo con algo escrito: un Enter suelto no cambia el cliente.
                e.preventDefault();
                pick(matches[active]);
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                setOpen(false);
                e.currentTarget.blur();
              }
            }}
          />
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          {open && (
            <div ref={listRef} role="listbox" className="absolute inset-x-0 top-full z-40 mt-1 max-h-72 overflow-y-auto rounded-xl border border-white/10 bg-ink-900 p-1 shadow-2xl">
              {matches.length ? (
                matches.slice(0, 200).map((c, i) => (
                  <button
                    type="button"
                    role="option"
                    aria-selected={c.id === value}
                    key={c.id}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(c)}
                    onMouseEnter={() => setActive(i)}
                    className={`flex w-full items-baseline gap-2 rounded-lg px-3 py-1.5 text-left text-sm ${i === active ? 'bg-accent/15 text-slate-100' : 'text-slate-300'} ${c.id === value ? 'font-semibold' : ''}`}
                  >
                    <span className="font-mono">{c.code}</span>
                    {c.name !== c.code && <span className="truncate text-[11px] text-slate-500">{c.name}</span>}
                    {c.requiredFps && <span className="ml-auto text-[10px] text-amber-300">{c.requiredFps} fps{c.fpsOnlyTakeover ? ' takeover' : ''}</span>}
                  </button>
                ))
              ) : (
                <p className="px-3 py-2 text-[12px] text-slate-500">Ningún cliente empieza por “{query}”. Créalo con el botón de al lado.</p>
              )}
            </div>
          )}
        </div>
        <button type="button" className="btn-ghost shrink-0" onClick={() => setAdding((v) => !v)} title="Nuevo cliente">
          <UserPlus className="h-4 w-4" />
        </button>
      </div>
      {adding && (
        <div className="grid gap-2 rounded-xl border border-accent/30 bg-accent/5 p-3 sm:grid-cols-[1fr_1fr_120px_auto]">
          <input className="input font-mono uppercase" placeholder="Código (KFC)" value={code} onChange={(e) => setCode(e.target.value)} />
          <input className="input" placeholder="Nombre comercial" value={name} onChange={(e) => setName(e.target.value)} />
          <select className="input" value={fps} onChange={(e) => setFps(e.target.value)} title="Cuadros por segundo obligatorios">
            <option value="">fps libre</option>
            {[15, 24, 25, 30].map((f) => (
              <option key={f} value={f}>
                {f} fps
              </option>
            ))}
          </select>
          <button type="button" className="btn-primary" onClick={create}>
            <Plus className="h-4 w-4" /> Crear
          </button>
        </div>
      )}
    </div>
  );
}
