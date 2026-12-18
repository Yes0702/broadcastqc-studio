import { useRef, useState } from "react";
import {
  Building2,
  Download,
  Monitor,
  Plus,
  Ruler,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { Client, ClientFormat } from "../core/naming";
import { aspectLabel, downloadBlob } from "../core/format";
import { cleanCode, cleanText } from "../core/naming";
import { newClient, findClient } from "../core/clients";
import {
  deleteClient,
  setClients,
  setTolerance,
  toast,
  upsertClient,
  useStore,
} from "../store";
import { Card, Field, Toggle } from "./ui";
import { ImportScreens } from "./ImportScreens";

function FormatsEditor({
  client,
  onChange,
}: {
  client: Client;
  onChange: (f: ClientFormat[]) => void;
}) {
  const [name, setName] = useState("");
  const [w, setW] = useState("");
  const [h, setH] = useState("");
  const add = () => {
    const n = cleanText(name);
    if (!n || !+w || !+h)
      return toast("Escribe nombre, ancho y alto de la pantalla.", "warn");
    if (client.formats.some((f) => f.name === n))
      return toast(`${n} ya existe.`, "warn");
    onChange([
      ...client.formats,
      { name: n, width: Math.round(+w), height: Math.round(+h), uses: 0 },
    ]);
    setName("");
    setW("");
    setH("");
  };
  const sorted = [...client.formats].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[1fr_80px_80px_auto] gap-2">
        <input
          className="input !py-1.5 uppercase"
          placeholder="Pantalla / ubicación / pieza"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
        />
        <input
          className="input !py-1.5 font-mono"
          type="number"
          placeholder="Ancho"
          value={w}
          onChange={(e) => setW(e.target.value)}
        />
        <input
          className="input !py-1.5 font-mono"
          type="number"
          placeholder="Alto"
          value={h}
          onChange={(e) => setH(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
        />
        <button
          type="button"
          className="btn-primary !py-1.5"
          onClick={add}
          title="Agregar"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
      <div className="flex gap-1.5">
        <button
          type="button"
          className="chip hover:border-accent/50"
          onClick={() => {
            setW("1920");
            setH("1080");
          }}
        >
          HH 1920×1080
        </button>
        <button
          type="button"
          className="chip hover:border-accent/50"
          onClick={() => {
            setW("1080");
            setH("1920");
          }}
        >
          VV 1080×1920
        </button>
      </div>
      {sorted.length ? (
        <div className="overflow-hidden rounded-xl border border-white/[0.06]">
          <table className="w-full text-left text-[12px]">
            <thead className="bg-white/[0.03] text-[10px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-3 py-1.5">Pantalla</th>
                <th className="px-3 py-1.5">Medida</th>
                <th className="hidden px-3 py-1.5 sm:table-cell">Aspecto</th>
                <th className="hidden px-3 py-1.5 sm:table-cell">Usos</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {sorted.map((f) => (
                <tr key={f.name} className="border-t border-white/[0.04]">
                  <td className="px-3 py-1.5 text-slate-100">{f.name}</td>
                  <td className="px-3 py-1.5 font-mono text-slate-300">
                    {f.width}×{f.height}
                  </td>
                  <td className="hidden px-3 py-1.5 font-mono text-slate-400 sm:table-cell">
                    {aspectLabel(f.width, f.height)}
                  </td>
                  <td className="hidden px-3 py-1.5 font-mono text-slate-500 sm:table-cell">
                    {f.uses}
                  </td>
                  <td className="px-2 text-right">
                    <button
                      type="button"
                      className="p-1 text-slate-500 hover:text-red-300"
                      onClick={() =>
                        onChange(
                          client.formats.filter((x) => x.name !== f.name),
                        )
                      }
                      title="Quitar"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-[11px] text-slate-500">
          Sin pantallas todavía. Agrégalas aquí o se irán aprendiendo con las
          entregas.
        </p>
      )}
    </div>
  );
}

export function ClientsView() {
  const clients = useStore((s) => s.clients);
  const tol = useStore((s) => s.tolerancePx);
  const [selId, setSelId] = useState<string | undefined>(clients[0]?.id);
  const [newCode, setNewCode] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const sel = clients.find((c) => c.id === selId) ?? clients[0];
  const save = (patch: Partial<Client>) =>
    sel &&
    upsertClient({ ...sel, ...patch, updatedAt: new Date().toISOString() });

  return (
    <div className="space-y-4">
      <ImportScreens onImported={(id) => setSelId(id)} />
      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card
            title="Clientes"
            icon={<Building2 className="h-4 w-4 text-accent" />}
          >
            <div className="mb-3 flex gap-2">
              <input
                className="input !py-1.5 font-mono uppercase"
                placeholder="Código nuevo (KFC)"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
              />
              <button
                type="button"
                className="btn-primary !py-1.5"
                onClick={() => {
                  const code = cleanCode(newCode).trim();
                  if (!code) return;
                  if (findClient(clients, code))
                    return toast(`${code} ya existe.`, "warn");
                  const c = newClient(code);
                  upsertClient(c);
                  setSelId(c.id);
                  setNewCode("");
                }}
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              {[...clients]
                .sort((a, b) => a.code.localeCompare(b.code))
                .map((c) => (
                  <button
                    type="button"
                    key={c.id}
                    onClick={() => setSelId(c.id)}
                    className={`w-full rounded-lg border px-3 py-2 text-left transition ${c.id === sel?.id ? "border-accent/50 bg-accent/10" : "border-white/[0.06] hover:border-white/15"}`}
                  >
                    <p className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                      {c.code}
                      {c.requiredFps && (
                        <span className="chip !text-[9px] text-amber-300">
                          {c.requiredFps} fps
                        </span>
                      )}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      {c.name !== c.code ? `${c.name} · ` : ""}
                      {c.formats.length} pantalla(s) · {c.campaigns.length}{" "}
                      campaña(s)
                    </p>
                  </button>
                ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="btn-ghost text-xs"
                onClick={() =>
                  downloadBlob(
                    new Blob([JSON.stringify(clients, null, 2)], {
                      type: "application/json",
                    }),
                    `clientes_broadcastqc_${new Date().toISOString().slice(0, 10)}.json`,
                  )
                }
              >
                <Download className="h-3.5 w-3.5" /> Exportar
              </button>
              <button
                type="button"
                className="btn-ghost text-xs"
                onClick={() => fileInput.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" /> Importar
              </button>
              <input
                ref={fileInput}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  try {
                    const data = JSON.parse(await f.text()) as Client[];
                    if (!Array.isArray(data) || !data.every((c) => c.code))
                      throw new Error("formato inválido");
                    // Fusión: mismas pantallas por nombre, se suman las nuevas.
                    const merged = [...clients];
                    for (const inc of data) {
                      const i = merged.findIndex(
                        (c) => c.code.toUpperCase() === inc.code.toUpperCase(),
                      );
                      if (i < 0)
                        merged.push({
                          ...newClient(inc.code, inc.name),
                          ...inc,
                        });
                      else {
                        const cur = merged[i];
                        const formats = [...cur.formats];
                        for (const fmt of inc.formats ?? [])
                          if (!formats.some((x) => x.name === fmt.name))
                            formats.push(fmt);
                        merged[i] = {
                          ...cur,
                          ...inc,
                          id: cur.id,
                          formats,
                          campaigns: [
                            ...new Set([
                              ...(cur.campaigns ?? []),
                              ...(inc.campaigns ?? []),
                            ]),
                          ],
                        };
                      }
                    }
                    setClients(merged);
                    toast(
                      `${data.length} cliente(s) importado(s) y fusionado(s).`,
                      "ok",
                    );
                  } catch (err) {
                    toast(
                      `No se pudo importar: ${err instanceof Error ? err.message : String(err)}`,
                      "error",
                    );
                  }
                }}
              />
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
              Los clientes se guardan en este navegador. Exporta el archivo y
              compártelo para que ejecutivos y programadores usen las mismas
              medidas.
            </p>
          </Card>

          <Card
            title="Tolerancia de medidas"
            icon={<Ruler className="h-4 w-4 text-accent" />}
          >
            <Field
              label={`±${tol} px entre la medida marcada y la real`}
              hint="Los artes suelen llegar 1–2 px distintos a lo marcado. Más allá de esta tolerancia se rechaza."
            >
              <input
                type="range"
                min={0}
                max={20}
                value={tol}
                onChange={(e) => setTolerance(+e.target.value)}
                className="w-full"
              />
            </Field>
          </Card>
        </div>

        {sel ? (
          <div className="min-w-0 space-y-4">
            <Card
              title={`Reglas de ${sel.code}`}
              icon={<Building2 className="h-4 w-4 text-accent" />}
              actions={
                <button
                  type="button"
                  className="btn-danger !px-2.5 !py-1 text-[11px]"
                  onClick={() => {
                    if (
                      !window.confirm(
                        `¿Eliminar el cliente ${sel.code} y todo lo aprendido?`,
                      )
                    )
                      return;
                    deleteClient(sel.id);
                    setSelId(undefined);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Eliminar
                </button>
              }
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Código en el nombre del archivo">
                  <input
                    className="input font-mono uppercase"
                    value={sel.code}
                    onChange={(e) => save({ code: cleanCode(e.target.value) })}
                  />
                </Field>
                <Field label="Nombre comercial">
                  <input
                    className="input"
                    value={sel.name}
                    onChange={(e) => save({ name: e.target.value })}
                  />
                </Field>
                <Field
                  label="Cuadros por segundo obligatorios (videos)"
                  hint="Ej.: KFC a 15 fps porque más cuadros afectan el rendimiento del player."
                >
                  <select
                    className="input"
                    value={sel.requiredFps ?? ""}
                    onChange={(e) =>
                      save({
                        requiredFps: e.target.value
                          ? +e.target.value
                          : undefined,
                      })
                    }
                  >
                    <option value="">Sin exigencia</option>
                    {[15, 24, 25, 29.97, 30].map((f) => (
                      <option key={f} value={f}>
                        {f} fps
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  label="Duraciones permitidas (s)"
                  hint="Separadas por coma. Vacío = cualquiera."
                >
                  <input
                    className="input font-mono"
                    key={sel.id}
                    defaultValue={sel.durations.join(", ")}
                    onBlur={(e) =>
                      save({
                        durations: e.target.value
                          .split(/[,;\s]+/)
                          .map(Number)
                          .filter((x) => x > 0),
                      })
                    }
                  />
                </Field>
              </div>
              <div className="mt-2">
                <Toggle
                  checked={sel.useHHVV}
                  onChange={(v) => save({ useHHVV: v })}
                  label="Marcar 1920×1080 como (HH) y 1080×1920 como (VV)"
                />
              </div>
              <Field label="Notas para el equipo">
                <textarea
                  className="input min-h-[70px]"
                  key={`n-${sel.id}`}
                  defaultValue={sel.notes}
                  onBlur={(e) => save({ notes: e.target.value })}
                />
              </Field>
            </Card>

            <Card
              title={`Pantallas y medidas de ${sel.code} (${sel.formats.length})`}
              icon={<Monitor className="h-4 w-4 text-accent" />}
            >
              <FormatsEditor
                client={sel}
                onChange={(formats) => save({ formats })}
              />
            </Card>

            <Card title="Campañas aprendidas">
              {sel.campaigns.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {sel.campaigns.map((c) => (
                    <span key={c} className="chip">
                      {c}
                      <button
                        type="button"
                        className="text-slate-500 hover:text-red-300"
                        onClick={() =>
                          save({
                            campaigns: sel.campaigns.filter((x) => x !== c),
                          })
                        }
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">
                  Se agregan solas al descargar o copiar nombres en “Preparar
                  entrega”.
                </p>
              )}
            </Card>
          </div>
        ) : (
          <Card>
            <p className="text-sm text-slate-400">
              Crea un cliente para empezar.
            </p>
          </Card>
        )}
      </div>
    </div>
  );
}
