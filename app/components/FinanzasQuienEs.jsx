'use client';
// app/components/FinanzasQuienEs.jsx — de quién es un movimiento (07/12,
// pedido de Tadeo: "no puedo corregir el proveedor o cliente").
//
//   ElegirQuien      el cliente o proveedor del movimiento, con buscador. En
//                    un ingreso salen primero los clientes; en un egreso, los
//                    proveedores. Si Gypi trajo un nombre que no está en
//                    ninguna lista, queda como opción "(sin ficha)".
//   RepartoClientes  un ingreso repartido entre varios clientes, cada uno con
//                    su porcentaje (reglas en app/lib/finanzasReparto.js).
import { plata } from "../lib/finanzasOperaciones";
import { MAX_PARTES, importesReparto, numeroPct, problemaReparto, sumaPct } from "../lib/finanzasReparto";
import { SelectBuscable } from "./ui";

const LIBRE = "t";

/** El valor del desplegable para lo que tiene la fila: "c<id>", "p<id>", "t" (solo nombre) o "". */
export function valorQuien({ cliente_id, proveedor_id, entidad } = {}) {
  if (Number(cliente_id)) return `c${Number(cliente_id)}`;
  if (Number(proveedor_id)) return `p${Number(proveedor_id)}`;
  return entidad ? LIBRE : "";
}

/** Lo elegido en el desplegable, como lo guarda la operación. */
export function quienDeValor(v, { clientes = [], proveedores = [], entidad = "" } = {}) {
  const s = String(v || "");
  if (s === LIBRE) return { cliente_id: null, proveedor_id: null, entidad: entidad || "" };
  const id = Number(s.slice(1));
  if (s.startsWith("c")) {
    const c = clientes.find((x) => Number(x.id) === id);
    if (c) return { cliente_id: id, proveedor_id: null, entidad: c.nombre };
  }
  if (s.startsWith("p")) {
    const p = proveedores.find((x) => Number(x.id) === id);
    if (p) return { cliente_id: null, proveedor_id: id, entidad: p.nombre };
  }
  return { cliente_id: null, proveedor_id: null, entidad: "" };
}

/** Reparte 100% en n partes iguales (lo que sobra, a la última). */
export function pctIguales(n) {
  if (n < 1) return [];
  const base = Math.floor(10000 / n) / 100;
  const out = Array.from({ length: n }, () => base);
  out[n - 1] = Math.round((100 - base * (n - 1)) * 100) / 100;
  return out.map((x) => String(x).replace(".", ","));
}

/**
 * @param {{ fila: { cliente_id?, proveedor_id?, entidad?, importe: number }, clientes: object[], proveedores: object[], onChange: (q: object) => void, "aria-label"?: string }} props
 */
export function ElegirQuien({ fila, clientes = [], proveedores = [], onChange, ...rest }) {
  const valor = valorQuien(fila);
  const activos = (lista, actual) => lista.filter((x) => x.activo !== false || String(x.id) === String(actual));
  const grupoClientes = (
    <optgroup key="c" label="Clientes">
      {activos(clientes, fila.cliente_id).map((c) => <option key={`c${c.id}`} value={`c${c.id}`}>{c.nombre}</option>)}
    </optgroup>
  );
  const grupoProveedores = (
    <optgroup key="p" label="Proveedores">
      {activos(proveedores, fila.proveedor_id).map((p) => <option key={`p${p.id}`} value={`p${p.id}`}>{p.nombre}</option>)}
    </optgroup>
  );
  return (
    <SelectBuscable className="g-input w-full min-w-[200px] !py-1 text-[13px]" {...rest} value={valor}
      onChange={(e) => onChange(quienDeValor(e.target.value, { clientes, proveedores, entidad: fila.entidad }))}>
      <option value="">Sin cliente ni proveedor</option>
      {valor === LIBRE && <option value={LIBRE}>{fila.entidad} (sin ficha)</option>}
      {fila.importe > 0 ? [grupoClientes, grupoProveedores] : [grupoProveedores, grupoClientes]}
    </SelectBuscable>
  );
}

/**
 * @param {{ importe: number, moneda?: string, partes: { cliente_id: number|string, pct: string }[], clientes: object[], onChange: (partes: object[] | null) => void, nombre?: string }} props
 */
export function RepartoClientes({ importe, moneda = "ARS", partes, clientes = [], onChange, nombre = "" }) {
  const importes = importesReparto(importe, partes.map((p) => ({ pct: numeroPct(p.pct) || 0 })));
  const problema = problemaReparto(partes);
  const suma = sumaPct(partes);
  const lista = clientes.filter((c) => c.activo !== false || partes.some((p) => String(p.cliente_id) === String(c.id)));
  const poner = (i, cambios) => onChange(partes.map((p, j) => (j === i ? { ...p, ...cambios } : p)));
  const sumar = () => {
    const pcts = pctIguales(partes.length + 1);
    onChange([...partes, { cliente_id: "", pct: "" }].map((p, j) => ({ ...p, pct: pcts[j] })));
  };
  const quitar = (i) => {
    const quedan = partes.filter((_, j) => j !== i);
    if (quedan.length < 2) { onChange(null); return; }
    const pcts = pctIguales(quedan.length);
    onChange(quedan.map((p, j) => ({ ...p, pct: pcts[j] })));
  };
  return (
    <div className="mt-1 p-2 rounded-lg border border-gypi-border bg-gypi-surface text-[12px]" role="group" aria-label={`Reparto entre clientes${nombre ? ` ${nombre}` : ""}`}>
      <p className="m-0 mb-1 font-semibold text-gypi-text">➗ Repartido entre clientes</p>
      <div className="flex flex-col gap-1">
        {partes.map((p, i) => (
          <div key={i} className="flex flex-wrap items-center gap-1.5">
            <span className="flex-1 min-w-[160px]">
              <SelectBuscable className="g-input w-full !py-1 text-[13px]" aria-label={`Cliente ${i + 1}${nombre ? ` ${nombre}` : ""}`} value={p.cliente_id ? String(p.cliente_id) : ""}
                onChange={(e) => poner(i, { cliente_id: e.target.value })}>
                <option value="">Elegí el cliente</option>
                {lista.map((c) => <option key={c.id} value={String(c.id)}>{c.nombre}</option>)}
              </SelectBuscable>
            </span>
            <label className="flex items-center gap-1">
              <input className="g-input w-[70px] !py-1 text-right font-mono" inputMode="decimal" aria-label={`Porcentaje del cliente ${i + 1}${nombre ? ` ${nombre}` : ""}`} value={p.pct}
                onChange={(e) => poner(i, { pct: e.target.value })} />%
            </label>
            <span className="font-mono w-[110px] text-right text-gypi-text">{plata(importes[i] || 0, moneda)}</span>
            <button type="button" className="g-btn g-btn-secondary !py-0 !px-1.5 text-[12px]" aria-label={`Quitar el cliente ${i + 1}`} onClick={() => quitar(i)}>✕</button>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-1">
        {partes.length < MAX_PARTES && <button type="button" className="g-btn g-btn-secondary !py-0.5 !px-2 text-[12px]" onClick={sumar}>＋ Otro cliente</button>}
        <button type="button" className="g-btn g-btn-secondary !py-0.5 !px-2 text-[12px]" onClick={() => onChange(null)}>Un solo cliente</button>
        <span className={Math.abs(suma - 100) < 0.01 ? "text-gypi-green" : "text-gypi-amber-ink"}>Suma {suma.toLocaleString("es-AR")}%</span>
      </div>
      {problema && <p role="alert" className="m-0 mt-1 text-gypi-red">⚠ {problema}</p>}
    </div>
  );
}
