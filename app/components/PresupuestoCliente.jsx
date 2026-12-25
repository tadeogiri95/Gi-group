'use client';
// app/components/PresupuestoCliente.jsx — 🧮 Presupuestero: el cliente sale
// de la agenda (pedido de Tadeo, 10/12; migración 235). Un buscador con los
// clientes de la agenda (Finanzas → Personas) y, si no está, "＋ Nuevo
// cliente" con todos sus datos ahí mismo. Antes de crear uno, Gypi lo busca
// en la agenda: si ya está lo elige y si hay nombres parecidos pregunta.
// Reglas en app/lib/presupuestoClientesServidor.js; datos de /api/presupuestos.
import { useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { Modal } from "./ui";
import { useToast } from "./ui/Toast";
import { buscarClientes, datosCliente } from "../lib/presupuestos";

const CAMPOS = [
  { id: "cuit", label: "CUIT", placeholder: "30-71446707-3", inputMode: "numeric", max: 20 },
  { id: "telefono", label: "Teléfono", placeholder: "351 153 471822", inputMode: "tel", max: 60 },
  { id: "email", label: "Email", placeholder: "cliente@mail.com", inputMode: "email", max: 160 },
  { id: "direccion", label: "Dirección de la obra o del cliente", placeholder: "Calle 123, Barrio, Ciudad", max: 200 },
  { id: "contacto", label: "Persona de contacto", placeholder: "Arq. Laura, la hija…", max: 200 },
  { id: "notas", label: "Notas", placeholder: "", max: 500 },
];

async function pedirCliente(body) {
  const r = await apiFetch("/api/presupuestos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "cliente", ...body }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "No se pudo guardar el cliente");
  return d;
}

/**
 * La ficha del cliente: alta (con nombre) o corregir sus datos (sin cambiar el nombre).
 * @param {{ cliente?: object|null, nombre?: string, onListo: (cliente: object) => void, onCerrar: () => void }} props
 */
export function FichaCliente({ cliente = null, nombre = "", onListo, onCerrar }) {
  const toast = useToast();
  const editar = !!cliente;
  const [f, setF] = useState(() => ({ nombre: cliente?.nombre || nombre, ...Object.fromEntries(CAMPOS.map((c) => [c.id, cliente?.[c.id] || ""])) }));
  const [parecidos, setParecidos] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setParecidos(null); setError(""); };

  const enviar = async (extra = {}) => {
    setEnviando(true);
    setError("");
    try {
      const datos = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, String(v).trim() || null]));
      const d = await pedirCliente({ ...(editar ? { clave: cliente.clave, editar: true } : {}), datos, ...extra });
      if (d.preguntar) { setParecidos(d.parecidos || []); return; }
      toast.success(d.nuevo ? `${d.cliente.nombre} quedó en la agenda` : editar ? "Datos guardados" : `${d.cliente.nombre} ya estaba en la agenda: quedó elegido`);
      onListo(d.cliente);
    } catch (e) {
      setError(e.message);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal open onClose={onCerrar} title={editar ? `Datos de ${cliente.nombre}` : "Nuevo cliente"}>
      {/* stopPropagation: la ficha se abre adentro de "Nuevo presupuesto" y su envío no tiene que crear el presupuesto */}
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); enviar(); }}>
        {!editar && (
          <label className="flex flex-col gap-1 text-[13px] text-gypi-dim">Nombre y apellido o razón social
            <input className="g-input" autoFocus value={f.nombre} maxLength={120} onChange={set("nombre")} placeholder="Aguilar Cecilia" />
          </label>
        )}
        {editar && <p className="m-0 text-[12px] text-gypi-dim">El nombre se corrige en Finanzas → Personas (lo usan la cuenta corriente y las OT).</p>}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {CAMPOS.map((c) => (
            <label key={c.id} className={`flex flex-col gap-1 text-[13px] text-gypi-dim ${c.id === "direccion" || c.id === "notas" ? "md:col-span-2" : ""}`}>{c.label}
              <input className="g-input" value={f[c.id]} maxLength={c.max} inputMode={c.inputMode} placeholder={c.placeholder} onChange={set(c.id)} />
            </label>
          ))}
        </div>
        {parecidos && (
          <div role="group" aria-label="Clientes parecidos" className="p-3 rounded-[10px] bg-gypi-amber/10 flex flex-col gap-2">
            <p className="m-0 text-[13px] text-gypi-amber-ink font-semibold">En la agenda hay nombres parecidos. ¿Es alguno de estos?</p>
            {parecidos.map((p) => (
              <button key={p.clave} type="button" className="g-btn g-btn-secondary text-left" disabled={enviando} onClick={() => enviar({ clave: p.clave })}>Sí, es {p.texto}</button>
            ))}
            <button type="button" className="g-btn g-btn-ghost" disabled={enviando} onClick={() => enviar({ es_otro: true })}>No, es otro cliente: darlo de alta</button>
          </div>
        )}
        {error && <div role="alert" className="text-[13px] text-gypi-red">{error}</div>}
        {!parecidos && (
          <button type="submit" className="g-btn g-btn-primary" disabled={enviando || !String(f.nombre).trim()}>
            {enviando ? "Guardando…" : editar ? "Guardar datos" : "Dar de alta y elegir"}
          </button>
        )}
      </form>
    </Modal>
  );
}

/**
 * Elegir el cliente del presupuesto.
 * @param {{ clientes: object[]|null, cliente: string, clienteId: number|null, onElegir: (c: { nombre: string, cliente_id: number|null, clave?: string }) => void,
 *   onAgenda: (c: object) => void, autoFocus?: boolean, textoInicial?: string }} props
 *   clientes: la agenda (null mientras carga); onAgenda: un cliente nuevo o corregido, para sumarlo a la lista.
 */
export default function ClientePresupuesto({ clientes, cliente, clienteId, onElegir, onAgenda, autoFocus = false, textoInicial = "" }) {
  const [texto, setTexto] = useState(textoInicial);
  const [cambiando, setCambiando] = useState(!cliente);
  const [ficha, setFicha] = useState(null);
  const elegido = useMemo(() => (clientes || []).find((c) => clienteId && c.cliente_id === clienteId) || null, [clientes, clienteId]);
  const resultados = useMemo(() => buscarClientes(clientes || [], texto), [clientes, texto]);

  const elegir = (c) => {
    onElegir({ nombre: c.nombre, cliente_id: c.cliente_id || null, clave: c.clave });
    setTexto("");
    setCambiando(false);
  };
  // Una persona de la agenda que todavía no es cliente pasa a serlo al elegirla
  const elegirDeAgenda = async (c) => {
    if (c.cliente_id) { elegir(c); return; }
    setFicha({ cliente: c });
  };
  const listo = (c) => {
    onAgenda(c);
    elegir(c);
    setFicha(null);
  };

  const fichaVentana = ficha && <FichaCliente cliente={ficha.cliente || null} nombre={ficha.nombre || ""} onListo={listo} onCerrar={() => setFicha(null)} />;

  if (cliente && !cambiando) {
    const datos = datosCliente(elegido);
    return (
      <div role="group" className="p-3 rounded-[10px] border border-gypi-border bg-gypi-surf-lo" aria-label="Cliente elegido">
        <div className="flex flex-wrap items-start gap-2">
          <div className="flex-1 min-w-[200px]">
            <div className="font-bold text-[15px] break-words">{cliente}</div>
            <div className="text-[12px] text-gypi-dim break-words">
              {elegido ? (datos || "Sin datos de contacto cargados") : clienteId ? "De la agenda" : "Escrito a mano: elegilo de la agenda para tener sus datos"}
            </div>
          </div>
          {elegido && <button type="button" className="g-btn g-btn-ghost text-[13px]" onClick={() => setFicha({ cliente: elegido })}>✎ Datos</button>}
          <button type="button" className="g-btn g-btn-secondary text-[13px]" onClick={() => setCambiando(true)}>Cambiar</button>
        </div>
        {fichaVentana}
      </div>
    );
  }

  return (
    <div>
      <div className="flex gap-2">
        <input className="g-input flex-1" role="combobox" aria-expanded={texto.trim().length > 0} aria-controls="clientes-agenda" aria-label="Buscar cliente en la agenda"
          autoFocus={autoFocus} placeholder={clientes === null ? "Cargando la agenda…" : "Buscar cliente: nombre, CUIT o teléfono"} value={texto} onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (resultados[0]) elegirDeAgenda(resultados[0]); } }} />
        {cliente && <button type="button" className="g-btn g-btn-ghost" onClick={() => { setTexto(""); setCambiando(false); }}>Cancelar</button>}
      </div>
      {texto.trim().length > 0 && (
        <ul id="clientes-agenda" role="listbox" aria-label="Clientes de la agenda" className="list-none p-0 m-0 mt-1 rounded-[10px] border border-gypi-border bg-gypi-surface max-h-[280px] overflow-y-auto">
          {resultados.map((c) => (
            <li key={c.clave} role="option" aria-selected="false">
              <button type="button" onClick={() => elegirDeAgenda(c)}
                className="w-full min-h-[48px] text-left px-3 py-2 bg-transparent border-none border-b border-gypi-border cursor-pointer text-gypi-text font-body">
                <span className="block text-[14px] font-semibold">{c.nombre}{!c.cliente_id && <span className="text-[12px] text-gypi-dim font-normal"> · en la agenda, todavía no es cliente</span>}</span>
                {datosCliente(c) && <span className="block text-[12px] text-gypi-dim">{datosCliente(c)}</span>}
              </button>
            </li>
          ))}
          <li>
            <button type="button" onClick={() => setFicha({ nombre: texto.trim() })}
              className="w-full min-h-[48px] text-left px-3 py-2 bg-transparent border-none cursor-pointer text-gypi-amber-ink font-bold font-body text-[14px]">
              ＋ Nuevo cliente «{texto.trim()}»
            </button>
          </li>
        </ul>
      )}
      {!texto.trim() && clientes !== null && (
        <button type="button" className="g-btn g-btn-ghost mt-1 text-[13px]" onClick={() => setFicha({ nombre: "" })}>＋ Nuevo cliente</button>
      )}
      {fichaVentana}
    </div>
  );
}
