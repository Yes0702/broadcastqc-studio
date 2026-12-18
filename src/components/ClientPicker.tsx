import { useState } from 'react';
import { Plus, UserPlus } from 'lucide-react';
import type { Client } from '../core/naming';
import { cleanCode } from '../core/naming';
import { newClient, findClient } from '../core/clients';
import { toast, upsertClient, useStore } from '../store';

/** Selector de cliente con alta rápida de un cliente nuevo. */
export function ClientPicker({ value, onChange }: { value?: string; onChange: (id: string) => void }) {
  const clients = useStore((s) => s.clients);
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [fps, setFps] = useState('');

  const sorted = [...clients].sort((a, b) => b.uses - a.uses || a.code.localeCompare(b.code));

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
        <select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled>
            Elige el cliente…
          </option>
          {sorted.map((c) => (
            <option key={c.id} value={c.id}>
              {c.code}
              {c.name !== c.code ? ` · ${c.name}` : ''}
              {c.requiredFps ? ` · ${c.requiredFps} fps` : ''}
            </option>
          ))}
        </select>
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
