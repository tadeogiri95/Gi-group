'use client';
// app/components/FinanzasPlazosFijos.jsx — Finanzas → 💰 Cajas y bancos →
// 🏦 Plazos fijos (parte 8 del plan del 11/11; /api/finanzas/plazos-fijos,
// reglas en app/lib/finanzasPlazosFijos.js). Sin migración.
//
// Se sube la planilla de plazos fijos vigentes que baja el banco (.xls del
// Credicoop, .xlsx o .csv): Gypi carga solo lo que falta, sin repetir, con el
// interés aparte. Cuando un plazo vence, un botón registra que la plata
// volvió al banco y el interés (en el mes en que vence).
// 12/11: si un plazo quedó dos veces (lo cargó Gypi y también está en el
// libro), un aviso deja anular las de Gypi de un toque.
// 22/12 (T6): arriba, si la cuenta de plazo fijo cuadra con la planilla del
// banco y, si no, qué certificados explican la diferencia.
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { plata } from "../lib/finanzasOperaciones";
import { grillaDeArchivo } from "../lib/finanzasExtracto";
import { cuentasPorDefecto, fechaPf, leerPlazosFijos } from "../lib/finanzasPlazosFijos";
import { Modal, SelectBuscable, Spinner } from "./ui";
import { useToast } from "./ui/Toast";
import SeleccionarTodos from "./ui/SeleccionarTodos";
import BotonCargar from "./FinanzasCargar";
import { tomarFiltro } from "../lib/filtroPendiente";

async function postPf(body) {
  const res = await apiFetch("/api/finanzas/plazos-fijos", { method: "POST", body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(d.error || "No se pudo completar"), { datos: d });
  return d;
}

const SITUACION = {
  vigente: { texto: "Vigente", clase: "text-gypi-text" },
  vencido: { texto: "Venció: falta registrar", clase: "text-gypi-amber-ink font-semibold" },
  terminado: { texto: "Volvió al banco", clase: "text-gypi-dim" },
  sin_cargar: { texto: "Sin cargar", clase: "text-gypi-dim" },
};

/** Qué se carga de cada plazo, en palabras. */
function queSeCarga(f) {
  if (f.estado === "dolares") return "En dólares: cargalo a mano";
  const banco = f.cambios?.length ? " Lo que ya trajo el extracto del banco pasa a la cuenta que corresponde." : "";
  if (!f.ops.length) return f.cambios?.length ? `Ya está en el extracto del banco.${banco}` : "Ya está en Gypi";
  const partes = f.ops.map((o) => {
    const paso = String(o.origen_id).split(":").pop();
    if (paso === "c") return "la constitución";
    if (paso === "r") return "el vencimiento";
    if (paso === "ij") return `el interés que vino con el capital en el banco (${plata(o.total)})`;
    return `el interés (${plata(o.total)})`;
  });
  const lista = partes.length > 1 ? `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}` : partes[0];
  return `${f.ya.length ? `Ya estaba: ${f.ya.join(" y ")}. ` : ""}Se carga ${lista}.${banco}`;
}

function Importar({ datos, onCerrar, onCargado }) {
  const toast = useToast();
  const [leido, setLeido] = useState(null);
  const [banco, setBanco] = useState(datos.por_defecto?.banco || "");
  const [cuentaPf, setCuentaPf] = useState(datos.por_defecto?.cuenta_pf || "");
  const [plan, setPlan] = useState(null);
  const [fechas, setFechas] = useState({});
  const [omitir, setOmitir] = useState(new Set());
  const [error, setError] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  async function subir(file) {
    if (!file) return;
    setError(null);
    setPlan(null);
    setOcupado(true);
    try {
      const grilla = await grillaDeArchivo(new Uint8Array(await file.arrayBuffer()), { maxFilas: 2000, maxCols: 40 });
      if (!grilla) throw new Error("Es un PDF: subí la planilla en Excel (.xls o .xlsx) o .csv que baja del banco.");
      const r = leerPlazosFijos(grilla);
      if (r.error) throw new Error(r.error);
      const tesoreria = [
        ...datos.bancos.map((t) => ({ ...t, tipo: "banco" })),
        ...datos.cuentas_pf.map((t) => ({ ...t, tipo: "plazo_fijo" })),
      ];
      const sugeridas = cuentasPorDefecto(tesoreria, grilla.slice(0, 30).flat().join(" "));
      if (sugeridas.cuenta_pf) setCuentaPf(sugeridas.cuenta_pf);
      if (sugeridas.banco) setBanco(sugeridas.banco);
      setLeido(r);
    } catch (e) {
      setError(e.message || "No pude leer el archivo");
    }
    setOcupado(false);
  }

  // Cada vez que cambia la planilla o las cuentas, qué se cargaría
  useEffect(() => {
    if (!leido || !banco || !cuentaPf) return undefined;
    let vivo = true;
    setOcupado(true);
    postPf({ accion: "ver", plazos: leido.plazos, banco, cuenta_pf: cuentaPf, exportado: leido.exportado })
      .then((d) => {
        if (!vivo) return;
        setPlan(d);
        setError(null);
        // 13/11: lo que parece estar ya en el banco arranca sin tildar
        const dudosos = (d.filas || []).filter((f) => f.repetidos?.length).map((f) => f.plazo.certificado);
        if (dudosos.length) setOmitir((s) => new Set([...s, ...dudosos]));
      })
      .catch((e) => { if (vivo) { setPlan(null); setError(e.message); } })
      .finally(() => { if (vivo) setOcupado(false); });
    return () => { vivo = false; };
  }, [leido, banco, cuentaPf]);

  const conOps = plan ? plan.filas.filter((f) => f.ops.length) : [];
  const elegidas = conOps.filter((f) => !omitir.has(f.plazo.certificado));
  const operaciones = elegidas.reduce((n, f) => n + f.ops.length, 0);
  const tildar = (cert) => setOmitir((s) => { const n = new Set(s); if (n.has(cert)) n.delete(cert); else n.add(cert); return n; });
  // K4 (28/11): "Seleccionar todo" no suma los que parecen estar ya en el banco (esos, de a uno)
  const sinDudas = conOps.filter((f) => !f.repetidos?.length).map((f) => f.plazo.certificado);

  async function cargar() {
    setError(null);
    setOcupado(true);
    try {
      const d = await postPf({ accion: "cargar", plazos: leido.plazos, banco, cuenta_pf: cuentaPf, exportado: leido.exportado, fechas, omitir: [...omitir],
        forzar: conOps.filter((f) => f.repetidos?.length && !omitir.has(f.plazo.certificado)).map((f) => f.plazo.certificado) });
      toast.success(d.cargadas ? `✅ Se cargaron ${d.cargadas} ${d.cargadas === 1 ? "operación" : "operaciones"} de plazos fijos` : "✅ Lista de plazos fijos al día: no había nada para cargar");
      onCargado();
    } catch (e) {
      setError(e.message);
      setOcupado(false);
    }
  }

  return (
    <Modal open onClose={ocupado ? () => {} : onCerrar} title="🏦 Importar plazos fijos del banco" maxWidth={860}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0 text-[13px] text-gypi-dim">
          Subí la planilla de plazos fijos vigentes que bajás del home banking (en el Credicoop: Plazos fijos → Vigentes → Exportar). Gypi carga solo lo que falta: los que ya están no se repiten. El interés va aparte, en Rendimientos financieros, el día que vence.
        </p>
        <label className="flex flex-col gap-1 text-[13px] font-semibold">
          Planilla del banco
          <input type="file" accept=".xls,.xlsx,.csv,application/vnd.ms-excel" aria-label="Planilla de plazos fijos" disabled={ocupado} onChange={(e) => subir(e.target.files?.[0])} />
        </label>
        {leido && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-[13px] font-semibold">
                Sale de y vuelve a
                <SelectBuscable className="g-input w-full" aria-label="Banco del plazo fijo" value={banco} onChange={(e) => setBanco(e.target.value)}>
                  <option value="">Elegí el banco…</option>
                  {datos.bancos.map((t) => <option key={t.cuenta} value={t.cuenta}>{t.nombre}</option>)}
                </SelectBuscable>
              </label>
              <label className="flex flex-col gap-1 text-[13px] font-semibold">
                Cuenta del plazo fijo
                <SelectBuscable className="g-input w-full" aria-label="Cuenta del plazo fijo" value={cuentaPf} onChange={(e) => setCuentaPf(e.target.value)}>
                  <option value="">Elegí la cuenta…</option>
                  {datos.cuentas_pf.map((t) => <option key={t.cuenta} value={t.cuenta}>{t.nombre}</option>)}
                </SelectBuscable>
              </label>
            </div>
            {leido.exportado && <p className="m-0 text-[13px] text-gypi-dim">Planilla bajada el {fechaPf(leido.exportado)}: {leido.plazos.length} {leido.plazos.length === 1 ? "plazo fijo" : "plazos fijos"}.</p>}
            {leido.avisos.length > 0 && (
              <ul className="m-0 pl-5 text-[13px] text-gypi-amber-ink" aria-label="Avisos de la planilla">
                {leido.avisos.map((a) => <li key={a}>{a}</li>)}
              </ul>
            )}
          </>
        )}
        {ocupado && <Spinner size={18} />}
        {plan && (
          <div className="overflow-x-auto border border-gypi-border rounded-lg">
            <SeleccionarTodos etiqueta="los plazos fijos" total={sinDudas.length} elegidos={sinDudas.filter((c) => !omitir.has(c)).length}
              onTodos={() => setOmitir((s) => { const n = new Set(s); for (const c of sinDudas) n.delete(c); return n; })}
              onNinguno={() => setOmitir(new Set(conOps.map((f) => f.plazo.certificado)))} />
            <table className="w-full border-collapse text-[13px]" aria-label="Plazos fijos de la planilla">
              <thead>
                <tr className="bg-gypi-surface text-left">
                  <th className="px-2 py-1.5"><span className="sr-only">Cargar</span></th>
                  <th className="px-2 py-1.5">Certificado</th>
                  <th className="px-2 py-1.5">Constituido</th>
                  <th className="px-2 py-1.5">Vence</th>
                  <th className="px-2 py-1.5 text-right">Depositado</th>
                  <th className="px-2 py-1.5 text-right">Interés</th>
                  <th className="px-2 py-1.5">Qué se carga</th>
                </tr>
              </thead>
              <tbody>
                {plan.filas.map((f) => {
                  const p = f.plazo;
                  const carga = f.ops.length > 0;
                  const nueva = f.ops.some((o) => String(o.origen_id).endsWith(":c"));
                  return (
                    <tr key={p.certificado} className={`border-t border-gypi-border ${carga ? "" : "text-gypi-dim"}`}>
                      <td className="px-2 py-1">
                        {carga && <input type="checkbox" checked={!omitir.has(p.certificado)} onChange={() => tildar(p.certificado)} aria-label={`Cargar el plazo fijo ${p.certificado}`} />}
                      </td>
                      <td className="px-2 py-1 font-mono">{p.certificado}</td>
                      <td className="px-2 py-1">
                        {nueva
                          ? <input type="date" className="g-input w-[150px]" aria-label={`Fecha en que se constituyó el ${p.certificado}`} max={p.vencimiento} value={fechas[p.certificado] || f.fecha_alta || ""} onChange={(e) => setFechas((x) => ({ ...x, [p.certificado]: e.target.value }))} />
                          : fechaPf(f.fecha_alta)}
                      </td>
                      <td className="px-2 py-1 whitespace-nowrap">{fechaPf(p.vencimiento)}</td>
                      <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{plata(p.depositado, p.moneda)}</td>
                      <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{plata(p.interes, p.moneda)}</td>
                      <td className="px-2 py-1">
                        {queSeCarga(f)}
                        {f.repetidos?.length > 0 && (
                          <span role="note" className="block mt-1 p-1.5 rounded bg-gypi-red/10 border border-gypi-red/40 text-[12px]">
                            {f.repetidos.map((t) => <span key={t} className="block">{t}</span>)}
                            Quedó sin tildar. Tildalo solo si es otro distinto.
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {plan && conOps.some((f) => f.ops.some((o) => String(o.origen_id).endsWith(":c"))) && (
          <p className="m-0 text-[12px] text-gypi-dim">La planilla del banco no trae el día en que se constituyó: Gypi propone el día en que la bajaste. Si lo sabés, cambialo.</p>
        )}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" disabled={ocupado} onClick={onCerrar}>Cerrar</button>
          {plan && (
            <button type="button" className="g-btn g-btn-primary" disabled={ocupado} onClick={cargar}>
              {operaciones ? `Cargar (${operaciones} ${operaciones === 1 ? "operación" : "operaciones"})` : "Guardar la lista"}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function Vencidos({ pendientes, onCerrar, onHecho }) {
  const toast = useToast();
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState(null);
  const [repetido, setRepetido] = useState(false);
  async function registrar(confirmar = false) {
    setOcupado(true);
    setError(null);
    try {
      const d = await postPf({ accion: "vencidos", ...(confirmar ? { confirmar_repetido: true } : {}) });
      toast.success(`✅ ${d.plazos} ${d.plazos === 1 ? "plazo fijo volvió" : "plazos fijos volvieron"} al banco, con el interés aparte${d.corregidas ? ` (${d.corregidas} ${d.corregidas === 1 ? "renglón del extracto pasó" : "renglones del extracto pasaron"} a su cuenta)` : ""}`);
      onHecho();
    } catch (e) {
      setRepetido(Boolean(e.datos?.repetido));
      setError(e.message);
      setOcupado(false);
    }
  }
  const interes = pendientes.reduce((s, p) => s + (p.falta.i ? p.interes : 0) + (p.falta.interes_junto || 0), 0);
  return (
    <Modal open onClose={ocupado ? () => {} : onCerrar} title="Plazos fijos vencidos" maxWidth={560}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0 text-[13px] text-gypi-dim">Se registra que lo depositado volvió al banco y, aparte, el interés ganado, con la fecha del vencimiento.</p>
        <ul className="list-none m-0 p-0 flex flex-col gap-1" aria-label="Vencidos para registrar">
          {pendientes.map((p) => (
            <li key={p.certificado} className="flex flex-wrap gap-x-2 text-[13px] border-b border-gypi-border py-1">
              <span className="font-mono">N° {p.certificado}</span>
              <span>venció el {fechaPf(p.vencimiento)}</span>
              <span className="flex-1 text-right font-mono">{p.falta.r ? plata(p.depositado) : ""}{p.falta.i ? ` + interés ${plata(p.interes)}` : ""}</span>
              {p.falta.ajustes?.length > 0 && (
                <span className="basis-full text-[12px] text-gypi-dim">Ya está en el extracto del banco: ese renglón pasa a la cuenta que corresponde, no se carga otra vez.</span>
              )}
              {p.falta.interes_junto > 0 && (
                <span className="basis-full text-[12px] text-gypi-dim">El banco devolvió capital e interés juntos: se registra aparte el interés ganado, <b className="font-mono">{plata(p.falta.interes_junto)}</b>.</span>
              )}
            </li>
          ))}
        </ul>
        {interes > 0 && <p className="m-0 text-[13px]">Intereses: <b className="font-mono">{plata(interes)}</b></p>}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" disabled={ocupado} onClick={onCerrar}>Cerrar</button>
          {repetido
            ? <button type="button" className="g-btn g-btn-primary" disabled={ocupado} onClick={() => registrar(true)}>{ocupado ? "Registrando…" : "Es otro distinto, registrarlo igual"}</button>
            : <button type="button" className="g-btn g-btn-primary" disabled={ocupado} onClick={() => registrar()}>{ocupado ? "Registrando…" : "Registrar"}</button>}
        </div>
      </div>
    </Modal>
  );
}

const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");

/** Los plazos que quedaron dos veces: se anula la que cargó Gypi y queda la del libro o el extracto. */
function Repetidos({ repetidos, onCerrar, onHecho }) {
  const toast = useToast();
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState(null);
  async function anular() {
    setOcupado(true);
    setError(null);
    try {
      const d = await postPf({ accion: "anular_repetidos" });
      const extra = [d.corregidas ? `${d.corregidas} ${d.corregidas === 1 ? "renglón del extracto pasó" : "renglones del extracto pasaron"} a su cuenta` : "",
        d.intereses ? `${d.intereses} ${d.intereses === 1 ? "interés registrado" : "intereses registrados"} aparte` : ""].filter(Boolean).join(", ");
      toast.success(`✅ ${d.anuladas === 1 ? "Se anuló 1 repetida" : `Se anularon ${d.anuladas} repetidas`}${extra ? ` (${extra})` : ""}`);
      onHecho();
    } catch (e) {
      setError(e.message);
      setOcupado(false);
    }
  }
  return (
    <Modal open onClose={ocupado ? () => {} : onCerrar} title="Plazos fijos repetidos" maxWidth={680}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0 text-[13px] text-gypi-dim">
          Estas operaciones las cargó Gypi y también están en el libro o en el extracto del banco, con el mismo importe.
          Se anula la de Gypi (queda tachada y el libro borra su renglón) y queda la otra. Si el renglón del extracto quedó contra
          otra cuenta, pasa a la del plazo fijo o a Intereses Ganados. Si el banco devolvió capital e interés en un solo renglón
          (aunque haya retenido parte del interés), queda ese renglón y el interés que de verdad entró se registra aparte.
        </p>
        <ul className="list-none m-0 p-0 flex flex-col gap-2" aria-label="Repetidas">
          {repetidos.map((r) => (
            <li key={r.id} className="text-[13px] border-b border-gypi-border pb-2">
              <span className="flex flex-wrap gap-x-2">
                <b className="font-mono">{plata(r.total)}</b>
                <span>{r.tipo}</span>
                <span className="text-gypi-dim">{fechaCorta(r.fecha)}</span>
              </span>
              <span className="block text-gypi-red">Se anula: {r.descripcion || "la de Gypi"}</span>
              <span className="block text-gypi-dim">Queda la {r.otra.origen} del {fechaCorta(r.otra.fecha)}{r.otra.descripcion ? `: ${r.otra.descripcion}` : ""}</span>
            </li>
          ))}
        </ul>
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" disabled={ocupado} onClick={onCerrar}>Cerrar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={ocupado} onClick={anular}>{ocupado ? "Anulando…" : `Anular las ${repetidos.length} de Gypi`}</button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * 22/12 (T2): el banco devolvió capital e interés en un renglón y todo quedó en
 * la cuenta del plazo fijo (de plazos que no estaban en la planilla). Un toque
 * pasa cada interés a Intereses Ganados: el banco no cambia y el plazo fijo
 * queda en cero.
 */
function InteresesDentro({ dentro, onCerrar, onHecho }) {
  const toast = useToast();
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState(null);
  const total = dentro.reduce((s, x) => s + x.interes, 0);
  async function separar() {
    setOcupado(true);
    setError(null);
    try {
      const d = await postPf({ accion: "separar_intereses" });
      toast.success(`✅ ${d.intereses === 1 ? "Se registró 1 interés" : `Se registraron ${d.intereses} intereses`} en Intereses Ganados (${plata(d.interes || 0)})`);
      onHecho();
    } catch (e) {
      setError(e.message);
      setOcupado(false);
    }
  }
  return (
    <Modal open onClose={ocupado ? () => {} : onCerrar} title="Intereses dentro del plazo fijo" maxWidth={680}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0 text-[13px] text-gypi-dim">
          El banco devolvió el capital y el interés juntos, y todo quedó en la cuenta del plazo fijo. Por eso esa cuenta
          queda por debajo de lo que tenés invertido y el interés no aparece en el Estado de Resultados.
          Se registra cada interés aparte, de la cuenta del plazo fijo a Intereses Ganados. El saldo del banco no cambia.
        </p>
        <ul className="list-none m-0 p-0 flex flex-col gap-2" aria-label="Intereses para separar">
          {dentro.map((x) => (
            <li key={x.certificado} className="text-[13px] border-b border-gypi-border pb-2">
              <span className="flex flex-wrap gap-x-2">
                <b className="font-mono">{x.certificado}</b>
                <span className="text-gypi-dim">volvió el {fechaPf(x.fecha)}</span>
              </span>
              <span className="block">Depositado {plata(x.capital)} · volvió {plata(x.devuelto)} · interés <b className="font-mono">{plata(x.interes)}</b></span>
            </li>
          ))}
        </ul>
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" disabled={ocupado} onClick={onCerrar}>Cerrar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={ocupado} onClick={separar}>{ocupado ? "Registrando…" : `Pasar ${plata(total)} a Intereses Ganados`}</button>
        </div>
      </div>
    </Modal>
  );
}

const MOTIVO = {
  falta: "está en la planilla y no en Gypi. Importá la planilla y se carga solo.",
  no_planilla: "Gypi lo tiene invertido y no está en la planilla. Si es nuevo, importá la última planilla; si ya volvió, falta registrar la devolución.",
  otro_importe: "en Gypi tiene otro importe que en la planilla.",
  no_cero: "ya volvió al banco y en Gypi no quedó en cero.",
  sin_numero: "no dice de qué plazo fijo es.",
};
const deMas = (dif) => `${plata(Math.abs(dif))} de ${dif > 0 ? "más" : "menos"} en Gypi`;

/** 22/12 (T6): si la cuenta de plazo fijo de Gypi es igual a la planilla del banco, y si no, por qué. */
export function CuadrePlazos({ cuadre, avisos = false }) {
  return (cuadre || []).map((c) => (
    <div key={c.cuenta} role="group" aria-label={`Control de ${c.nombre}`}
      className={`mb-2 p-2 rounded-lg border text-[13px] text-gypi-text ${c.cuadra ? "border-gypi-border" : "border-gypi-red/40 bg-gypi-red/5"}`}>
      {c.cuadra
        ? <p className="m-0"><b className="text-gypi-green">✓ {c.nombre} cuadra con la planilla del banco</b>: {plata(c.planilla)} en {c.invertidos} {c.invertidos === 1 ? "plazo" : "plazos"}{c.dif ? ` (${plata(Math.abs(c.dif))} de redondeo)` : ""}.</p>
        : c.importado
          ? <p className="m-0"><b className="text-gypi-red">⚠ {c.nombre} no cuadra con la planilla del banco</b>: Gypi dice {plata(c.saldo)} y la planilla {plata(c.planilla)} ({deMas(c.dif)}).</p>
          : <p className="m-0"><b>{c.nombre}</b>: Gypi dice {plata(c.saldo)} y todavía no importaste la planilla de ese banco para comparar.</p>}
      {c.importado && <p className="m-0 text-gypi-dim">Última planilla importada: {fechaPf(c.importado)}.</p>}
      {!c.cuadra && avisos && <p className="m-0 mt-1"><b>Primero tocá los avisos de acá abajo</b>: pueden arreglar la diferencia solos.</p>}
      {c.importado && c.partidas.length > 0 && (
        <ul className="list-none m-0 mt-1 p-0 flex flex-col gap-1" aria-label="Qué explica la diferencia">
          {c.partidas.slice(0, 50).map((x) => (
            <li key={x.certificado || `op${x.op.id}`}>
              <b>{x.certificado ? `N° ${x.certificado}` : `Movimiento del ${fechaPf(x.op.fecha)}`}</b> ({deMas(x.dif)}): {MOTIVO[x.motivo]}
              {x.op?.descripcion && <span className="text-gypi-dim"> {x.op.descripcion}</span>}
            </li>
          ))}
        </ul>
      )}
      {c.importado && c.cruzadas.length > 0 && (
        <details className="mt-1 text-gypi-dim">
          <summary className="cursor-pointer">{c.cruzadas.length} movimientos con el número cruzado, que se compensan entre sí</summary>
          <p className="m-0 mt-1">Uno quedó de más y otro de menos por el mismo importe. No cambia el total y no hay que hacer nada.</p>
          <ul className="list-none m-0 mt-1 p-0">
            {c.cruzadas.map((x) => <li key={x.certificado || `op${x.op.id}`}>{x.certificado ? `N° ${x.certificado}` : `Movimiento del ${fechaPf(x.op.fecha)}`}: {deMas(x.dif)}</li>)}
          </ul>
        </details>
      )}
    </div>
  ));
}

/** A5 (17/12): ➕ Registrar → Moví plata → 🏦 Plazos fijos del banco: el mismo Importar. */
export function RegistrarPlazoFijo({ onCerrar, onHecho }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let vivo = true;
    apiFetch("/api/finanzas/plazos-fijos").then(async (res) => {
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudieron leer los plazos fijos");
      if (vivo) setDatos(d);
    }).catch((e) => { if (vivo) setError(e.message); });
    return () => { vivo = false; };
  }, []);
  if (!datos || error) {
    return (
      <Modal open onClose={onCerrar} title="🏦 Importar plazos fijos del banco" maxWidth={480}>
        {error ? <p role="alert" className="m-0 text-[14px] text-gypi-red">⚠ {error}</p> : <div className="flex justify-center py-6"><Spinner /></div>}
      </Modal>
    );
  }
  return <Importar datos={datos} onCerrar={onCerrar} onCargado={onHecho} />;
}

export default function FinanzasPlazosFijos({ onCambio }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [verVencidos, setVerVencidos] = useState(false);
  const [terminados, setTerminados] = useState(false);
  const [verRepetidos, setVerRepetidos] = useState(false);
  const [verDentro, setVerDentro] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const res = await apiFetch("/api/finanzas/plazos-fijos");
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudieron leer los plazos fijos");
      setDatos(d);
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  // 26/12: desde "Para decidir hoy" se abren directo los vencidos para registrar
  const [abrirVencidos, setAbrirVencidos] = useState(false);
  useEffect(() => { if (tomarFiltro("plazos") === "vencidos") setAbrirVencidos(true); }, []);
  useEffect(() => {
    if (abrirVencidos && datos?.pendientes?.length) { setVerVencidos(true); setAbrirVencidos(false); }
  }, [abrirVencidos, datos]);

  const vigentes = useMemo(() => (datos?.plazos || []).filter((p) => p.situacion !== "terminado"), [datos]);
  const viejos = useMemo(() => (datos?.plazos || []).filter((p) => p.situacion === "terminado"), [datos]);
  const hecho = () => { setVerVencidos(false); setVerRepetidos(false); setVerDentro(false); cargar(); onCambio?.(); };
  const dentro = datos?.dentro || [];
  const visibles = terminados ? [...vigentes, ...viejos] : vigentes;
  const depositado = vigentes.filter((p) => p.situacion !== "sin_cargar" && p.moneda !== "USD").reduce((s, p) => s + p.depositado, 0);
  const intereses = vigentes.filter((p) => p.situacion !== "sin_cargar" && p.moneda !== "USD").reduce((s, p) => s + p.interes, 0);

  return (
    <section aria-label="Plazos fijos del banco" className="mb-4 p-3 border border-gypi-border rounded-lg">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <div className="flex-1 min-w-[220px]">
          <h2 className="m-0 text-[14px] font-bold text-gypi-text">🏦 Plazos fijos</h2>
          <p className="m-0 text-[13px] text-gypi-dim">Importá la planilla del banco: se carga lo nuevo sin repetir y el interés va aparte.</p>
        </div>
        {/* A5 (17/12): el mismo paso de ➕ Registrar */}
        <BotonCargar documentos={["plazo_fijo"]} onHecho={hecho} className="g-btn g-btn-secondary">📥 Importar del banco</BotonCargar>
      </div>
      {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
      {!datos && !error && <Spinner size={18} />}
      <CuadrePlazos cuadre={datos?.cuadre} avisos={Boolean(datos?.repetidos?.length || dentro.length || datos?.pendientes?.length)} />
      {datos?.repetidos?.length > 0 && (
        <button type="button" onClick={() => setVerRepetidos(true)}
          className="w-full mb-2 p-3 rounded-lg border border-gypi-red/40 bg-gypi-red/10 text-left text-[14px] font-semibold text-gypi-red cursor-pointer">
          ⚠ {datos.repetidos.length === 1 ? "1 operación de plazo fijo está" : `${datos.repetidos.length} operaciones de plazos fijos están`} dos veces (en Gypi y en el libro o el extracto): revisar y anular las repetidas
        </button>
      )}
      {dentro.length > 0 && (
        <button type="button" onClick={() => setVerDentro(true)}
          className="w-full mb-2 p-3 rounded-lg border border-gypi-amber/40 bg-gypi-amber/10 text-left text-[14px] font-semibold text-gypi-amber-ink cursor-pointer">
          💰 {dentro.length === 1 ? "1 interés quedó" : `${dentro.length} intereses quedaron`} dentro de la cuenta del plazo fijo ({plata(dentro.reduce((s, x) => s + x.interes, 0))}): pasarlos a Intereses Ganados
        </button>
      )}
      {datos?.pendientes.length > 0 && (
        <button type="button" onClick={() => setVerVencidos(true)}
          className="w-full mb-2 p-3 rounded-lg border border-gypi-amber/40 bg-gypi-amber/10 text-left text-[14px] font-semibold text-gypi-amber-ink cursor-pointer">
          🏦 {datos.pendientes.length === 1 ? "1 plazo fijo venció" : `${datos.pendientes.length} plazos fijos vencieron`}: registrar que volvieron al banco y el interés
        </button>
      )}
      {datos && !datos.plazos.length && <p className="m-0 text-[13px] text-gypi-dim">Todavía no importaste ningún plazo fijo.</p>}
      {datos && vigentes.length > 0 && (
        <p className="m-0 mb-1 text-[13px] text-gypi-text">
          Vigentes: <b className="font-mono">{plata(depositado)}</b> depositados · <b className="font-mono">{plata(intereses)}</b> de interés a cobrar
        </p>
      )}
      {datos && visibles.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13px]" aria-label="Plazos fijos">
            <thead>
              <tr className="text-left text-gypi-dim">
                <th className="py-1 pr-2 font-semibold">Certificado</th>
                <th className="py-1 pr-2 font-semibold">Vence</th>
                <th className="py-1 pr-2 font-semibold text-right">Depositado</th>
                <th className="py-1 pr-2 font-semibold text-right">Interés</th>
                <th className="py-1 font-semibold">Situación</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((p) => (
                <tr key={p.certificado} className="border-t border-gypi-border">
                  <td className="py-1 pr-2 font-mono">{p.certificado}</td>
                  <td className="py-1 pr-2 whitespace-nowrap">{fechaPf(p.vencimiento)}</td>
                  <td className="py-1 pr-2 text-right font-mono whitespace-nowrap">{plata(p.depositado, p.moneda)}</td>
                  <td className="py-1 pr-2 text-right font-mono whitespace-nowrap">{plata(p.interes, p.moneda)}</td>
                  <td className={`py-1 ${SITUACION[p.situacion]?.clase || ""}`}>{SITUACION[p.situacion]?.texto || p.situacion}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {viejos.length > 0 && (
        <label className="flex items-center gap-2 mt-1 text-[13px] text-gypi-dim">
          <input type="checkbox" checked={terminados} onChange={(e) => setTerminados(e.target.checked)} /> Ver los que ya volvieron al banco ({viejos.length})
        </label>
      )}
      {verRepetidos && <Repetidos repetidos={datos.repetidos} onCerrar={() => setVerRepetidos(false)} onHecho={hecho} />}
      {verDentro && <InteresesDentro dentro={dentro} onCerrar={() => setVerDentro(false)} onHecho={hecho} />}
      {verVencidos && <Vencidos pendientes={datos.pendientes} onCerrar={() => setVerVencidos(false)} onHecho={hecho} />}
    </section>
  );
}
