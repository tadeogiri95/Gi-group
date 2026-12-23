'use client';
// app/components/FinanzasAvisoSinDevengar.jsx — A1 de la auditoría del 17/12:
// el aviso de un pago sin factura devengada, dentro de cada renglón de
// ➕ Cargar → 💸 Pagos. Reglas en app/lib/finanzasSinDevengar.js.
//
// Dos opciones grandes (decisión de Tadeo: se pregunta por renglón y "gasto
// del mes" viene marcado):
//   🧾 Es un gasto: devengarlo ahora → concepto (y mes), y se ve el asiento.
//   ⏳ Es un anticipo → el pago queda a cuenta hasta que llegue la factura.
// 23/12: si un ajuste de saldo dejó en 0 facturas ya cargadas, una tercera
// (y viene elegida): 📎 La factura ya está cargada → se tilda cuál y Gypi
// repone la deuda con un ajuste, sin cargar el gasto otra vez.
import { plata } from "../lib/finanzasOperaciones";
import { DESTINO_ANTICIPO, DESTINO_GASTO, DESTINO_YA_CARGADA, destinoDe, facturasElegidas } from "../lib/finanzasSinDevengar";
import { importeAReponer } from "../lib/finanzasFacturaTapada";
import { SelectBuscable } from "./ui";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const fechaCorta = (f) => (f ? `${String(f).slice(8, 10)}/${String(f).slice(5, 7)}/${String(f).slice(2, 4)}` : "");
const textoMes = (mes) => (/^\d{4}-\d{2}$/.test(String(mes || "")) ? `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}` : "");

function Opcion({ elegida, icono, titulo, detalle, onElegir, i, disabled }) {
  return (
    <button type="button" role="radio" aria-checked={elegida} disabled={disabled} onClick={onElegir}
      aria-label={`${titulo} (pago ${i + 1})`}
      className={`flex items-center gap-3 w-full text-left rounded-xl p-3 min-h-[56px] border-[1.5px] ${elegida ? "border-gypi-amber bg-gypi-amber/10" : "border-gypi-border bg-gypi-surface"}`}>
      <span aria-hidden="true" className="text-[22px] w-10 h-10 rounded-lg grid place-items-center bg-gypi-surf-lo shrink-0">{icono}</span>
      <span className="flex flex-col">
        <b className="text-[14px] text-gypi-text">{titulo}</b>
        <span className="text-[12px] text-gypi-dim">{detalle}</span>
      </span>
    </button>
  );
}

/**
 * @param {{ i: number, r: object, aviso: { deuda: number, falta: number }, nombre: string, conceptos: object[],
 *   centros?: object[], cuentas?: object[], fecha: string, cambiar: Function, disabled?: boolean }} props
 */
export default function AvisoSinDevengar({ i, r, aviso, nombre, conceptos, centros = [], fecha, cambiar, disabled = false }) {
  if (!aviso) return null;
  const destino = destinoDe(r, aviso);
  const tapadas = aviso.tapadas || null;
  const elegidas = new Set(facturasElegidas(r, aviso));
  const repone = importeAReponer(tapadas, [...elegidas]);
  const sumaElegidas = (tapadas?.facturas || []).filter((f) => elegidas.has(f.op_id)).reduce((t, f) => t + f.total, 0);
  const tildar = (id, si) => {
    const n = new Set(elegidas);
    if (si) n.add(id); else n.delete(id);
    cambiar(i, { rep_ids: [...n] });
  };
  const tipo = conceptos.find((t) => t.codigo === r.dev_tipo);
  const mes = r.dev_mes || String(fecha || "").slice(0, 7);
  const quien = nombre || "el proveedor";
  return (
    <div role="group" aria-label={`Pago ${i + 1} sin factura devengada`} className="rounded-xl p-3 border-[1.5px] border-gypi-amber/40 bg-gypi-amber/10 flex flex-col gap-2">
      <div>
        <div className="text-[14px] font-bold text-gypi-amber-ink">⚠️ Este pago no tiene factura devengada</div>
        <div className="text-[13px] text-gypi-text">
          Hoy le debemos a {quien} <b className="font-mono">{plata(Math.max(0, aviso.deuda), "ARS")}</b>
          {aviso.deuda < 0 ? <> (ya tiene <b className="font-mono">{plata(-aviso.deuda, "ARS")}</b> a favor nuestro)</> : null}.
          Quedan <b className="font-mono">{plata(aviso.falta, "ARS")}</b> sin factura: si se guarda así, el gasto no aparece en Resultados.
        </div>
      </div>
      <div role="radiogroup" aria-label={`Qué es lo que se paga sin factura (pago ${i + 1})`} className="flex flex-col gap-2">
        {tapadas && (
          <Opcion i={i} disabled={disabled} elegida={destino === DESTINO_YA_CARGADA} icono="📎" titulo="La factura ya está cargada"
            detalle="Un ajuste de saldo la dejó en 0: Gypi vuelve a poner la deuda, sin cargar el gasto otra vez" onElegir={() => cambiar(i, { destino: DESTINO_YA_CARGADA })} />
        )}
        <Opcion i={i} disabled={disabled} elegida={destino === DESTINO_GASTO} icono="🧾" titulo="Es un gasto: devengarlo ahora"
          detalle="Se anota el gasto del mes contra la deuda y después el pago" onElegir={() => cambiar(i, { destino: DESTINO_GASTO })} />
        <Opcion i={i} disabled={disabled} elegida={destino === DESTINO_ANTICIPO} icono="⏳" titulo="Es un anticipo"
          detalle="Queda a cuenta hasta que llegue la factura" onElegir={() => cambiar(i, { destino: DESTINO_ANTICIPO })} />
      </div>
      {destino === DESTINO_YA_CARGADA && tapadas && (
        <div className="flex flex-col gap-2">
          <div className="text-[12px] font-semibold text-gypi-dim">¿Qué factura estás pagando?</div>
          <ul className="list-none m-0 p-0 flex flex-col gap-1 max-h-[220px] overflow-y-auto" aria-label={`Facturas ya cargadas del pago ${i + 1}`}>
            {tapadas.facturas.map((f) => (
              <li key={f.op_id}>
                <label className="flex items-center gap-2 px-2 py-1.5 rounded-lg border border-gypi-border bg-gypi-surface cursor-pointer text-[13px]">
                  <input type="checkbox" checked={elegidas.has(f.op_id)} disabled={disabled} onChange={(e) => tildar(f.op_id, e.target.checked)}
                    aria-label={`Pago ${i + 1}: ${f.referencia || "factura"} del ${fechaCorta(f.fecha)}`} />
                  <span className="flex-1 min-w-0">
                    <b>{f.referencia || "Factura"}</b> · {fechaCorta(f.fecha)}
                    {f.detalle && <span className="block text-[12px] text-gypi-dim truncate">{f.detalle}</span>}
                  </span>
                  <b className="font-mono">{plata(f.total, "ARS")}</b>
                </label>
              </li>
            ))}
          </ul>
          {repone > 0 && (
            <div className="rounded-lg bg-gypi-surface border border-gypi-border p-2 text-[12.5px] text-gypi-text" aria-label={`Asiento del pago ${i + 1}`}>
              <div className="text-[12px] font-bold uppercase tracking-wide text-gypi-dim mb-1">Así queda en el libro</div>
              <div>1. Ajuste de saldo: vuelve a deberse a {quien} <b className="font-mono">{plata(repone, "ARS")}</b> (no es un gasto nuevo: el gasto ya está en Resultados)</div>
              <div>2. Proveedores · {quien} a la caja o el banco del pago</div>
              {sumaElegidas > repone + 0.5 && <div className="text-gypi-amber-ink">Se reponen {plata(repone, "ARS")}: es lo que había bajado el ajuste de saldo.</div>}
            </div>
          )}
        </div>
      )}
      {destino === DESTINO_GASTO && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <label className="flex flex-col gap-1 text-[12px] font-semibold text-gypi-dim flex-1 min-w-[200px]">
              Concepto del gasto
              <SelectBuscable className="g-input" aria-label={`Concepto del gasto del pago ${i + 1}`} value={r.dev_tipo || ""} disabled={disabled}
                onChange={(e) => cambiar(i, { dev_tipo: e.target.value, dev_centro: "" })}>
                <option value="">Elegí el concepto (luz, honorarios…)</option>
                {conceptos.map((t) => <option key={t.codigo} value={t.codigo}>{t.nombre || t.codigo}</option>)}
              </SelectBuscable>
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-semibold text-gypi-dim">
              Mes del gasto
              <input type="month" className="g-input" aria-label={`Mes del gasto del pago ${i + 1}`} value={mes} disabled={disabled}
                onChange={(e) => e.target.value && cambiar(i, { dev_mes: e.target.value })} />
            </label>
            {tipo?.pide_cc && (
              <label className="flex flex-col gap-1 text-[12px] font-semibold text-gypi-dim min-w-[170px]">
                Centro de costo
                <select className="g-input" aria-label={`Centro de costo del pago ${i + 1}`} value={r.dev_centro || ""} disabled={disabled}
                  onChange={(e) => cambiar(i, { dev_centro: e.target.value })}>
                  <option value="">Elegí el centro</option>
                  {centros.filter((c) => c.activo !== false).map((c) => <option key={c.codigo} value={c.codigo}>{c.nombre || c.codigo}</option>)}
                </select>
              </label>
            )}
          </div>
          {tipo && (
            <div className="rounded-lg bg-gypi-surface border border-gypi-border p-2 text-[12.5px] text-gypi-text" aria-label={`Asiento del pago ${i + 1}`}>
              <div className="text-[12px] font-bold uppercase tracking-wide text-gypi-dim mb-1">Así queda en el libro</div>
              <div>1. {tipo.nombre || tipo.codigo} ({textoMes(mes)}) a Proveedores · {quien}: <b className="font-mono">{plata(aviso.falta, "ARS")}</b></div>
              <div>2. Proveedores · {quien} a la caja o el banco del pago</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
