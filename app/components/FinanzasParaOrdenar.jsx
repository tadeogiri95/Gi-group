'use client';
// app/components/FinanzasParaOrdenar.jsx — A3 de la auditoría del 17/12: la
// bandeja "Asientos para ordenar", arriba de Finanzas → 📆 Devengamiento.
// Reglas en app/lib/finanzasParaOrdenar.js; datos de /api/finanzas/para-ordenar.
//
// Cada proveedor que cobró sin factura devengada es una tarjeta con dos
// salidas: 🧾 Devengar como gasto (concepto y mes, viene marcado) o ⏳ Es un
// anticipo. Si no hay nada, no se muestra.
//
// A2 (17/12): abajo, los gastos que se devengan siempre (luz, gas, agua,
// internet, teléfono, alquiler, honorarios, seguros) pagados directo de la
// caja, con 🔁 Pasar por el proveedor o Dejar así; y ⚙️ la lista de esos
// conceptos (reglas en app/lib/finanzasDevengarSiempre.js). Sin nada para
// ordenar queda una sola línea con ⚙️.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { plata } from "../lib/finanzasOperaciones";
import { conOpId, olvidarOp } from "../lib/operacionUnica";
import { gastoParaDevengar } from "../lib/finanzasSinDevengar";
import { Modal, SelectBuscable } from "./ui";
import { useToast } from "./ui/Toast";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const textoMes = (mes) => (/^\d{4}-\d{2}$/.test(String(mes || "")) ? `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}` : "");
const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");

async function postJson(url, body) {
  const res = await apiFetch(url, { method: "POST", body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || "No se pudo guardar");
  return d;
}

/** Una tarjeta: el proveedor, cuánto tiene a favor y las dos salidas. */
function Tarjeta({ it, conceptos, centros, onListo }) {
  const toast = useToast();
  const [tipo, setTipo] = useState(conceptos.some((c) => c.codigo === it.fin_tipo) ? it.fin_tipo : "");
  const [mes, setMes] = useState(String(it.ultimo_pago || "").slice(0, 7));
  const [centro, setCentro] = useState("");
  const [haciendo, setHaciendo] = useState(null);
  const elegido = conceptos.find((c) => c.codigo === tipo);
  const falta = !elegido ? "Elegí el concepto" : elegido.pide_cc && !centro ? "Elegí el centro de costo" : null;

  async function devengar() {
    if (falta) { toast.error(falta); return; }
    setHaciendo("gasto");
    const canal = `para-ordenar-${it.proveedor_id}`;
    try {
      const gasto = gastoParaDevengar({ proveedor: it.proveedor_id, dev_tipo: tipo, dev_mes: mes, dev_centro: centro }, { falta: it.a_favor },
        { fecha: it.ultimo_pago, tipos: conceptos, descripcion: "Devengado desde Asientos para ordenar (pago sin factura)" });
      await postJson("/api/finanzas/operaciones", conOpId(canal, { accion: "gasto", gasto }));
      olvidarOp(canal);
      toast.success(`Listo: ${elegido.nombre || elegido.codigo} de ${it.nombre} quedó devengado`);
      onListo();
    } catch (e) {
      toast.error(e.message);
      setHaciendo(null);
    }
  }
  async function anticipo() {
    setHaciendo("anticipo");
    try {
      await postJson("/api/finanzas/para-ordenar", { accion: "anticipo", proveedor_id: it.proveedor_id, monto: it.a_favor });
      toast.success(`${it.nombre}: queda como anticipo hasta que llegue la factura`);
      onListo();
    } catch (e) {
      toast.error(e.message);
      setHaciendo(null);
    }
  }

  const ocupado = Boolean(haciendo);
  return (
    <li className="rounded-xl border border-gypi-border bg-gypi-surface p-3 flex flex-col gap-2" aria-label={`Para ordenar: ${it.nombre}`}>
      <div className="flex flex-wrap items-baseline gap-2">
        <b className="text-[15px] flex-1 min-w-[160px]">{it.nombre}</b>
        <span className="rounded-full px-2.5 py-1 text-[12px] font-bold bg-gypi-amber/15 text-gypi-amber-ink font-mono">{plata(it.a_favor, "ARS")} a favor</span>
      </div>
      <div className="text-[13px] text-gypi-dim">Se le pagó más de lo devengado. Último pago: {fechaCorta(it.ultimo_pago)}.</div>
      <div className="flex flex-wrap gap-2 items-end">
        <label className="flex flex-col gap-1 text-[12px] font-semibold text-gypi-dim flex-1 min-w-[200px]">
          Concepto del gasto
          <SelectBuscable className="g-input" aria-label={`Concepto del gasto de ${it.nombre}`} value={tipo} disabled={ocupado} onChange={(e) => { setTipo(e.target.value); setCentro(""); }}>
            <option value="">Elegí el concepto (luz, honorarios…)</option>
            {conceptos.map((t) => <option key={t.codigo} value={t.codigo}>{t.nombre || t.codigo}</option>)}
          </SelectBuscable>
        </label>
        <label className="flex flex-col gap-1 text-[12px] font-semibold text-gypi-dim">
          Mes del gasto
          <input type="month" className="g-input" aria-label={`Mes del gasto de ${it.nombre}`} value={mes} disabled={ocupado} onChange={(e) => e.target.value && setMes(e.target.value)} />
        </label>
        {elegido?.pide_cc && (
          <label className="flex flex-col gap-1 text-[12px] font-semibold text-gypi-dim min-w-[160px]">
            Centro de costo
            <select className="g-input" aria-label={`Centro de costo de ${it.nombre}`} value={centro} disabled={ocupado} onChange={(e) => setCentro(e.target.value)}>
              <option value="">Elegí el centro</option>
              {centros.map((c) => <option key={c.codigo} value={c.codigo}>{c.nombre || c.codigo}</option>)}
            </select>
          </label>
        )}
      </div>
      {elegido && (
        <div className="text-[12.5px] text-gypi-text">
          Queda: {elegido.nombre || elegido.codigo} ({textoMes(mes)}) a Proveedores · {it.nombre}: <b className="font-mono">{plata(it.a_favor, "ARS")}</b>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="g-btn g-btn-primary min-h-[44px] flex-1" disabled={ocupado} onClick={devengar}>
          {haciendo === "gasto" ? "Devengando…" : "🧾 Devengar como gasto"}
        </button>
        <button type="button" className="g-btn g-btn-secondary min-h-[44px] flex-1" disabled={ocupado} onClick={anticipo}>
          {haciendo === "anticipo" ? "Guardando…" : "⏳ Es un anticipo"}
        </button>
      </div>
    </li>
  );
}

const normal = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
/** El proveedor que se propone: el que ya tiene, o el que se llama como la entidad escrita. */
function proveedorPropuesto(it, proveedores) {
  if (it.proveedor_id && proveedores.some((p) => Number(p.id) === it.proveedor_id)) return String(it.proveedor_id);
  const e = normal(it.entidad);
  if (!e) return "";
  const p = proveedores.find((x) => normal(x.nombre) === e) || proveedores.find((x) => normal(x.nombre).includes(e) || e.includes(normal(x.nombre)));
  return p ? String(p.id) : "";
}

/** A2: un gasto que se devenga siempre, pagado directo de la caja. */
function TarjetaDirecto({ it, proveedores, onListo }) {
  const toast = useToast();
  const [prov, setProv] = useState(() => proveedorPropuesto(it, proveedores));
  const [haciendo, setHaciendo] = useState(null);
  const elegido = proveedores.find((p) => String(p.id) === prov);

  async function pasar() {
    if (!elegido) { toast.error("Elegí el proveedor"); return; }
    setHaciendo("pasar");
    const canal = `pasar-proveedor-${it.id}`;
    try {
      await postJson("/api/finanzas/operaciones", conOpId(canal, { accion: "pasar_por_proveedor", id: it.id, proveedor_id: elegido.id }));
      olvidarOp(canal);
      toast.success(`Listo: ${it.cuenta_nombre} quedó devengado y pagado a ${elegido.nombre}`);
      onListo();
    } catch (e) {
      toast.error(e.message);
      setHaciendo(null);
    }
  }
  async function dejar() {
    setHaciendo("dejar");
    try {
      await postJson("/api/finanzas/para-ordenar", { accion: "dejar_directo", operacion_id: it.id });
      onListo();
    } catch (e) {
      toast.error(e.message);
      setHaciendo(null);
    }
  }

  const ocupado = Boolean(haciendo);
  return (
    <li className="rounded-xl border border-gypi-border bg-gypi-surface p-3 flex flex-col gap-2" aria-label={`Pago directo: ${it.cuenta_nombre} del ${fechaCorta(it.fecha)}`}>
      <div className="flex flex-wrap items-baseline gap-2">
        <b className="text-[15px] flex-1 min-w-[160px]">{it.cuenta_nombre}</b>
        <span className="rounded-full px-2.5 py-1 text-[12px] font-bold bg-gypi-amber/15 text-gypi-amber-ink font-mono">{plata(it.total, "ARS")}</span>
      </div>
      <div className="text-[13px] text-gypi-dim">
        {fechaCorta(it.fecha)} · pagado de {it.caja_nombre}{it.entidad ? ` · ${it.entidad}` : ""}{it.descripcion ? ` · ${it.descripcion}` : ""}
      </div>
      {it.se_corrige ? (
        <>
          <label className="flex flex-col gap-1 text-[12px] font-semibold text-gypi-dim">
            Proveedor
            <SelectBuscable className="g-input" aria-label={`Proveedor de ${it.cuenta_nombre} del ${fechaCorta(it.fecha)}`} value={prov} disabled={ocupado} onChange={(e) => setProv(e.target.value)}>
              <option value="">Elegí el proveedor</option>
              {proveedores.map((p) => <option key={p.id} value={String(p.id)}>{p.nombre}</option>)}
            </SelectBuscable>
          </label>
          {elegido && (
            <div className="text-[12.5px] text-gypi-text">
              Queda: {it.cuenta_nombre} a Proveedores · {elegido.nombre}, y Proveedores a {it.caja_nombre}: <b className="font-mono">{plata(it.total, "ARS")}</b>
            </div>
          )}
        </>
      ) : (
        <div className="text-[12.5px] text-gypi-dim">Sale de otra pantalla (un cheque, una orden de pago…): se ordena desde ahí.</div>
      )}
      <div className="flex flex-wrap gap-2">
        {it.se_corrige && (
          <button type="button" className="g-btn g-btn-primary min-h-[44px] flex-1" disabled={ocupado} onClick={pasar}>
            {haciendo === "pasar" ? "Pasando…" : "🔁 Pasar por el proveedor"}
          </button>
        )}
        <button type="button" className="g-btn g-btn-secondary min-h-[44px] flex-1" disabled={ocupado} onClick={dejar}>
          {haciendo === "dejar" ? "Guardando…" : "Dejar así"}
        </button>
      </div>
    </li>
  );
}

/** A2: ⚙️ la lista de conceptos que se devengan siempre. */
function ConceptosSiempre({ datos, onCerrar, onGuardado }) {
  const toast = useToast();
  const [marcadas, setMarcadas] = useState(() => new Set(datos.siempre || []));
  const [buscar, setBuscar] = useState("");
  const [guardando, setGuardando] = useState(false);
  const todas = datos.cuentas_gasto || [];
  const q = normal(buscar);
  // Las marcadas arriba; después las demás, filtradas por lo que se busca
  const lista = [...todas.filter((c) => marcadas.has(c.codigo)), ...todas.filter((c) => !marcadas.has(c.codigo))]
    .filter((c) => !q || normal(c.nombre).includes(q) || c.codigo.includes(q));
  const cambiar = (codigo) => setMarcadas((m) => { const n = new Set(m); if (n.has(codigo)) n.delete(codigo); else n.add(codigo); return n; });

  async function guardar() {
    setGuardando(true);
    try {
      await postJson("/api/finanzas/para-ordenar", { accion: "conceptos", cuentas: [...marcadas] });
      toast.success("Listo: lista de conceptos guardada");
      onGuardado();
    } catch (e) {
      toast.error(e.message);
      setGuardando(false);
    }
  }

  return (
    <Modal open onClose={onCerrar} title="⚙️ Conceptos que se devengan siempre" maxWidth={560}>
      <div className="flex flex-col gap-2">
        <p className="m-0 text-[13px] text-gypi-text">
          Estos gastos se cargan primero contra el proveedor (la factura) y después se pagan. Si alguno se paga directo de la caja, Gypi avisa y lo deja acá para ordenar.
        </p>
        {!datos.siempre_guardada && (
          <p className="m-0 text-[12px] text-gypi-dim">Lista armada sola con {(datos.palabras || []).join(", ")}. Cambiala si hace falta.</p>
        )}
        <input type="search" className="g-input" aria-label="Buscar cuenta de gasto" placeholder="Buscar cuenta (luz, seguro…)" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        <ul className="list-none m-0 p-0 flex flex-col gap-1 max-h-[50vh] overflow-y-auto">
          {lista.map((c) => (
            <li key={c.codigo}>
              <label className="flex items-center gap-2 min-h-[44px] px-2 rounded-lg border border-gypi-border bg-gypi-surface text-[14px] cursor-pointer">
                <input type="checkbox" checked={marcadas.has(c.codigo)} onChange={() => cambiar(c.codigo)} aria-label={c.nombre} />
                <span className="flex-1">{c.nombre}</span>
                <span className="text-[12px] text-gypi-dim font-mono">{c.codigo}</span>
              </label>
            </li>
          ))}
          {!lista.length && <li className="text-[13px] text-gypi-dim">No hay cuentas de gasto con ese nombre.</li>}
        </ul>
        <div className="flex gap-2">
          <button type="button" className="g-btn g-btn-secondary min-h-[44px] flex-1" disabled={guardando} onClick={onCerrar}>Cancelar</button>
          <button type="button" className="g-btn g-btn-primary min-h-[44px] flex-1" disabled={guardando} onClick={guardar}>
            {guardando ? "Guardando…" : `Guardar (${marcadas.size})`}
          </button>
        </div>
      </div>
    </Modal>
  );
}

const DIRECTOS_A_LA_VISTA = 5;

/** La bandeja entera. Sin nada para ordenar, una línea con ⚙️; si falla la lectura, no se ve. */
export default function FinanzasParaOrdenar({ onCambio = null }) {
  const [datos, setDatos] = useState(null);
  const [verTodos, setVerTodos] = useState(false);
  const [config, setConfig] = useState(false);
  const cargar = useCallback(async () => {
    try {
      const res = await apiFetch("/api/finanzas/para-ordenar");
      const d = await res.json().catch(() => ({}));
      setDatos(res.ok && Array.isArray(d.items) ? d : null);
    } catch {
      setDatos(null);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  if (!datos) return null;
  const items = datos.items || [];
  const directos = datos.directos || [];
  const listo = () => { cargar(); onCambio?.(); };
  const botonConfig = (
    <button type="button" className="g-btn g-btn-secondary min-h-[44px]" onClick={() => setConfig(true)}>⚙️ Conceptos que se devengan siempre</button>
  );
  const ventana = config && <ConceptosSiempre datos={datos} onCerrar={() => setConfig(false)} onGuardado={() => { setConfig(false); listo(); }} />;
  if (!items.length && !directos.length) {
    if (!datos.cuentas_gasto) return null;
    return (
      <section aria-label="Asientos para ordenar" className="flex flex-wrap items-center gap-2 text-[13px] text-gypi-dim">
        <span className="flex-1 min-w-[200px]">🧹 Nada para ordenar: los pagos están devengados.</span>
        {botonConfig}
        {ventana}
      </section>
    );
  }
  const total = items.reduce((s, x) => s + x.a_favor, 0);
  const totalDirectos = directos.reduce((s, x) => s + x.total, 0);
  const aLaVista = verTodos ? directos : directos.slice(0, DIRECTOS_A_LA_VISTA);
  return (
    <section aria-label="Asientos para ordenar" className="rounded-lg border border-gypi-amber/40 bg-gypi-amber/10 p-3 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <b className="flex-1 min-w-[200px]">🧹 Asientos para ordenar ({items.length + directos.length})</b>
        {botonConfig}
      </div>
      {items.length > 0 && (
        <>
          <p className="m-0 text-[13px] text-gypi-text">
            A {items.length === 1 ? "este proveedor se le pagó" : "estos proveedores se les pagó"} sin la factura devengada ({plata(total, "ARS")} en total).
            Si es un gasto, devengalo para que aparezca en Resultados; si la factura llega después, marcalo como anticipo.
          </p>
          <ul className="list-none m-0 p-0 flex flex-col gap-2">
            {items.map((it) => (
              <Tarjeta key={it.proveedor_id} it={it} conceptos={datos.conceptos || []} centros={datos.centros || []} onListo={listo} />
            ))}
          </ul>
        </>
      )}
      {directos.length > 0 && (
        <>
          <p className="m-0 text-[13px] text-gypi-text">
            {directos.length === 1 ? "Este gasto se devenga siempre y se pagó" : `Estos ${directos.length} gastos se devengan siempre y se pagaron`} directo de la caja ({plata(totalDirectos, "ARS")}).
            Pasalos por el proveedor para que su cuenta corriente quede al día; el gasto del mes no cambia.
          </p>
          <ul className="list-none m-0 p-0 flex flex-col gap-2">
            {aLaVista.map((it) => <TarjetaDirecto key={it.id} it={it} proveedores={datos.proveedores || []} onListo={listo} />)}
          </ul>
          {directos.length > DIRECTOS_A_LA_VISTA && (
            <button type="button" className="g-btn g-btn-secondary min-h-[44px]" onClick={() => setVerTodos((v) => !v)}>
              {verTodos ? "Ver menos" : `Ver todos (${directos.length})`}
            </button>
          )}
        </>
      )}
      {ventana}
    </section>
  );
}
