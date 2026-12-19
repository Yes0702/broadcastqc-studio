import { useMemo, useState } from 'react';
import { Globe2, FileSpreadsheet, UserPlus } from 'lucide-react';
import { toExcelCSV, unitMeasure, type BsUnit } from '../core/broadsign';
import { countriesOf, groupNetwork, measureList, type NetClient } from '../core/network';
import { clientKey, norm, type Client, type ClientFormat } from '../core/naming';
import { findClient, newClient } from '../core/clients';
import { downloadBlob } from '../core/format';
import { setClients, toast, useStore } from '../store';
import { Card } from './ui';

export const ALL_COUNTRIES = '__all__';
const PAGE = 60;

function toFormat(m: string): ClientFormat {
  if (m === 'HH') return { name: 'HH', width: 1920, height: 1080, uses: 1 };
  if (m === 'VV') return { name: 'VV', width: 1080, height: 1920, uses: 1 };
  const [w, h] = m.split('x').map(Number);
  return { name: `${w}x${h}`, width: w, height: h, uses: 1 };
}

function codeOf(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9& ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

interface Props {
  units: BsUnit[];
  country: string;
  onCountry: (c: string) => void;
  /** Cliente de la red elegido (filtra las demás tarjetas). */
  selected?: NetClient;
  onSelect: (c?: NetClient) => void;
}

export function NetworkCard({ units, country, onCountry, selected, onSelect }: Props) {
  const clients = useStore((s) => s.clients);
  const [q, setQ] = useState('');
  const [showTests, setShowTests] = useState(false);
  const [limit, setLimit] = useState(PAGE);

  const all = useMemo(() => groupNetwork(units), [units]);
  const countries = useMemo(() => countriesOf(all), [all]);
  const multiCountry = countries.length > 1;

  const list = useMemo(() => {
    const nq = norm(q);
    const order = new Map(countries.map((c, i) => [c.country, i]));
    return all
      .filter((c) => (country === ALL_COUNTRIES || c.country === country) && (showTests || !c.test) && (!nq || norm(`${c.name} ${c.variants.join(' ')}`).includes(nq)))
      .sort((a, b) => (order.get(a.country) ?? 0) - (order.get(b.country) ?? 0) || b.units.length - a.units.length);
  }, [all, countries, country, showTests, q]);

  const inApp = (c: NetClient) => findClient(clients, c.name);
  const creatable = list.filter((c) => !c.test && !c.network && measureList(c).length);
  const label = country === ALL_COUNTRIES ? 'todos los países' : country;

  const exportClients = () => {
    const out: (string | number)[][] = [['País', 'Cliente', 'Otras formas en Broadsign', 'Pantallas', 'HH', 'VV', 'Otras medidas (pantallas)', 'LED sin medida', 'Sin marca', 'Medidas', 'Tipo', 'En la app']];
    list.forEach((c) =>
      out.push([
        c.country,
        c.name,
        c.variants.join(' / '),
        c.units.length,
        c.hh,
        c.vv,
        [...c.sizes.entries()].map(([s, n]) => `${s} (${n})`).join(', '),
        c.led,
        c.unmarked,
        measureList(c).join(', '),
        c.test ? 'Prueba / showroom' : c.network ? 'Red propia Enmedio' : 'Cliente',
        inApp(c)?.code ?? '',
      ]),
    );
    downloadBlob(toExcelCSV(out), `red_por_pais_y_cliente_${norm(label).replace(/\s+/g, '_').toLowerCase()}.csv`);
  };

  const exportUnits = () => {
    const out: (string | number)[][] = [['País', 'Cliente', 'Display Unit', 'Display Unit Id', 'Marcación', 'Ancho', 'Alto', 'Frames']];
    list.forEach((c) =>
      c.units.forEach((u) => {
        const m = unitMeasure(u);
        out.push([c.country, c.name, u.name, u.id, m.label, m.width ?? '', m.height ?? '', u.frames.map((f) => f.name).join(' | ')]);
      }),
    );
    downloadBlob(toExcelCSV(out), `red_pantallas_${norm(label).replace(/\s+/g, '_').toLowerCase()}.csv`);
  };

  const addToApp = () => {
    if (!creatable.length) return;
    if (!confirm(`Se crearán o actualizarán ${creatable.length} cliente(s) en “Clientes y pantallas” con sus medidas (HH, VV y ANCHOxALTO), sin nombres de pantallas. ¿Continuar?`)) return;
    const work = [...clients];
    let created = 0;
    let updated = 0;
    for (const c of creatable) {
      const found = findClient(work, c.name) ?? work.find((x) => clientKey(x.name) === clientKey(c.name));
      const ms = measureList(c).map(toFormat);
      if (found) {
        const formats = [...found.formats];
        const add = ms.filter((m) => !formats.some((f) => f.width === m.width && f.height === m.height));
        const countriesSet = new Set([...(found.countries ?? []), c.country]);
        if (add.length || countriesSet.size !== (found.countries ?? []).length) {
          const next: Client = { ...found, formats: [...formats, ...add], countries: [...countriesSet], updatedAt: new Date().toISOString() };
          work[work.indexOf(found)] = next;
          updated++;
        }
      } else {
        const code = codeOf(c.name);
        if (!code) continue;
        work.push({ ...newClient(code, c.name), formats: ms, countries: [c.country], notes: `Desde Broadsign: ${c.units.length} pantalla(s) en ${c.country}.` });
        created++;
      }
    }
    setClients(work);
    toast(`${created} cliente(s) nuevo(s) y ${updated} actualizado(s) con sus medidas.`, 'ok');
  };

  return (
    <Card
      title={`Clientes de la red · ${label} (${list.length})`}
      icon={<Globe2 className="h-4 w-4 text-accent" />}
      actions={
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-ghost !py-1.5 text-xs" onClick={exportUnits}>
            <FileSpreadsheet className="h-3.5 w-3.5" /> Excel pantallas
          </button>
          <button type="button" className="btn-primary !py-1.5 text-xs" onClick={exportClients}>
            <FileSpreadsheet className="h-3.5 w-3.5" /> Excel por país y cliente
          </button>
        </div>
      }
    >
      {multiCountry && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {[{ country: ALL_COUNTRIES, units: units.length, clients: countries.reduce((a, c) => a + c.clients, 0) }, ...countries].map((c) => (
            <button
              key={c.country}
              type="button"
              onClick={() => {
                onCountry(c.country);
                onSelect(undefined);
                setLimit(PAGE);
              }}
              className={`chip ${country === c.country ? '!border-accent/60 !bg-accent/15 text-slate-100' : 'hover:border-accent/40'}`}
            >
              {c.country === ALL_COUNTRIES ? 'Todos' : c.country} <span className="text-slate-400">· {c.clients} clientes · {c.units} pantallas</span>
            </button>
          ))}
        </div>
      )}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input className="input !py-1.5 sm:!w-64" placeholder="Buscar cliente…" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
          <input type="checkbox" checked={showTests} onChange={(e) => setShowTests(e.target.checked)} /> Incluir pruebas y showroom
        </label>
        {selected && (
          <button type="button" className="chip !border-accent/60 text-slate-100" onClick={() => onSelect(undefined)}>
            Viendo solo {selected.name} ({selected.country}) ✕
          </button>
        )}
      </div>
      <div className="overflow-x-auto rounded-xl border border-white/[0.06]">
        <table className="w-full text-left text-[12px]">
          <thead className="bg-white/[0.03] text-[10px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-3 py-2">Cliente</th>
              {country === ALL_COUNTRIES && <th className="px-3 py-2">País</th>}
              <th className="px-3 py-2">Pantallas</th>
              <th className="px-3 py-2">HH</th>
              <th className="px-3 py-2">VV</th>
              <th className="px-3 py-2">Otras medidas</th>
              <th className="px-3 py-2">LED sin medida</th>
              <th className="px-3 py-2">Sin marca</th>
              <th className="px-3 py-2">App</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, limit).map((c) => {
              const app = inApp(c);
              const active = selected?.key === c.key && selected.country === c.country;
              return (
                <tr key={`${c.country}|${c.key}`} onClick={() => onSelect(active ? undefined : c)} className={`cursor-pointer border-t border-white/[0.04] ${active ? 'bg-accent/10' : 'hover:bg-white/[0.03]'}`}>
                  <td className="px-3 py-1.5">
                    <p className="font-medium text-slate-100">
                      {c.name}
                      {c.network && <span className="ml-1.5 text-[10px] text-slate-400">red propia</span>}
                      {c.test && <span className="ml-1.5 text-[10px] text-amber-300">prueba</span>}
                    </p>
                    {c.variants.length > 0 && <p className="text-[10px] text-slate-500">también: {c.variants.slice(0, 4).join(', ')}{c.variants.length > 4 ? '…' : ''}</p>}
                  </td>
                  {country === ALL_COUNTRIES && <td className="px-3 py-1.5 text-slate-300">{c.country}</td>}
                  <td className="px-3 py-1.5 font-mono text-slate-200">{c.units.length}</td>
                  <td className="px-3 py-1.5 font-mono text-cyan-200">{c.hh || ''}</td>
                  <td className="px-3 py-1.5 font-mono text-cyan-200">{c.vv || ''}</td>
                  <td className="px-3 py-1.5 font-mono text-[11px] text-cyan-200">
                    {[...c.sizes.entries()]
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 6)
                      .map(([s, n]) => (n > 1 ? `${s} ×${n}` : s))
                      .join(', ')}
                    {c.sizes.size > 6 ? ` +${c.sizes.size - 6}` : ''}
                  </td>
                  <td className="px-3 py-1.5 font-mono text-amber-300">{c.led || ''}</td>
                  <td className="px-3 py-1.5 font-mono text-slate-400">{c.unmarked || ''}</td>
                  <td className="px-3 py-1.5 text-[11px]">{app ? <span className="text-emerald-300">{app.code}</span> : <span className="text-slate-500">—</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {list.length > limit && (
        <button type="button" className="btn-ghost mt-2 !py-1.5 text-xs" onClick={() => setLimit((l) => l + PAGE * 3)}>
          Ver más ({list.length - limit} restantes)
        </button>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
        <button type="button" className="btn-ghost !py-1.5 text-xs" disabled={!creatable.length} onClick={addToApp}>
          <UserPlus className="h-3.5 w-3.5" /> Agregar estos {creatable.length} clientes a “Clientes y pantallas”
        </button>
        <span>
          El cliente y el país salen del nombre de cada pantalla (EC, CL, MX, PE, CR; sin código = Colombia). HH/HZ = horizontal, VV/VT = vertical; la medida exacta, si viene en el nombre. Toca un cliente para ver solo sus pantallas abajo.
        </span>
      </div>
    </Card>
  );
}
