'use client';
// app/components/FinanzasPagosComun.jsx — piezas que comparten las órdenes de pago
// (salieron de FinanzasPagos.jsx en la auditoría 24/12, C1).
import { useState } from "react";
import { apiFetch } from "../lib/supabase";
import { plata } from "../lib/finanzasOperaciones";
import { numeroWhatsapp } from "../lib/compras";
import { FORMAS_CON_TERCERO, textoWhatsappCfo,
} from "../lib/finanzasPagos";
import { textoWhatsappResumen,
} from "../lib/finanzasResumenPago";
import { fotoBase64, subirImagen } from "../lib/foto";
import { conOpId, olvidarOp } from "../lib/operacionUnica";



export const normal = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** P4: el gasto sin factura que se devenga al guardar la orden (mismo pedido que ➕ Registrar → Pagos). */
export async function devengarGasto(gasto) {
  const canal = "orden-devengar";
  const res = await apiFetch("/api/finanzas/operaciones", { method: "POST", body: JSON.stringify(conOpId(canal, { accion: "gasto", gasto })) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`No se pudo devengar el gasto: ${d.error || "error"}`);
  olvidarOp(canal);
}

export async function postPagos(body) {
  const res = await apiFetch("/api/finanzas/pagos", { method: "POST", body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(d.error || "No se pudo guardar"), { datos: d });
  return d;
}

/** Abre WhatsApp con el link para el CFO. */
export function mandarWhatsapp(orden, url, datos) {
  const texto = textoWhatsappCfo(orden, url, { empresa: datos.empresa?.nombre || "", cfo: datos.cfo?.nombre || "" });
  const tel = numeroWhatsapp(datos.cfo?.telefono);
  window.open(`https://wa.me/${tel || ""}?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
}

/** Abre WhatsApp invitando al CFO a ver el resumen. */
export function mandarWhatsappResumen(resumen, ordenes, url, datos) {
  const texto = textoWhatsappResumen(resumen, ordenes, url, { empresa: datos.empresa?.nombre || "", cfo: datos.cfo?.nombre || "" });
  const tel = numeroWhatsapp(datos.cfo?.telefono);
  window.open(`https://wa.me/${tel || ""}?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
}

/** Subir (o cambiar) la foto del comprobante: de la cámara o de la galería. */
export function BotonComprobante({ url, etiqueta = "📎 Comprobante", onSubido, disabled }) {
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState(null);
  async function elegir(file) {
    if (!file) return;
    setSubiendo(true);
    setError(null);
    try {
      onSubido(await subirImagen(await fotoBase64(file)));
    } catch (e) {
      setError(e.message);
    }
    setSubiendo(false);
  }
  return (
    <span className="inline-flex flex-col gap-0.5">
      <label className={`g-btn g-btn-secondary text-[13px] cursor-pointer ${disabled ? "opacity-50" : ""}`}>
        {subiendo ? "Subiendo…" : url ? "📎 Cambiar comprobante" : etiqueta}
        <input type="file" accept="image/*" className="hidden" aria-label={url ? "Cambiar comprobante" : "Cargar comprobante"} disabled={disabled || subiendo} onChange={(e) => elegir(e.target.files?.[0])} />
      </label>
      {error && <span role="alert" className="text-[12px] text-gypi-red">{error}</span>}
    </span>
  );
}

export function campo(label, input) {
  return <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-text">{label}{input}</label>;
}

/* ─── Nueva orden ────────────────────────────────────────────────────── */

/** 04/12: qué pasa con la cuenta del cliente que paga (y aviso si paga más de lo que debe). */
export function AvisoCliente({ cliente, importe }) {
  if (!cliente) return null;
  const saldo = cliente.saldo;
  const pasa = saldo != null && importe > 0 && importe - saldo >= 0.01;
  return (
    <p className={`order-last w-full m-0 text-[12px] ${pasa ? "text-gypi-amber-ink" : "text-gypi-dim"}`} data-testid="aviso-cliente">
      {pasa
        ? `⚠ ${cliente.nombre} debe ${plata(Math.max(0, saldo), "ARS")}: pagaría ${plata(importe - Math.max(0, saldo), "ARS")} de más, que quedan a su favor.`
        : "Baja lo que nos debe el cliente y lo que le debemos al proveedor. No pasa por la caja ni el banco."}
    </p>
  );
}

/** Una forma guardada en la orden, como la muestra el formulario (✏ Corregir, 06/12). */
export function formaParaEditar(f) {
  const texto = (n) => (n == null || n === "" ? "" : String(n).replace(".", ","));
  const base = { forma: f.forma, ...FORMA_VACIA[f.forma], ...terceroParaEditar(f.tercero) };
  if (f.forma === "cheque_tercero") return { ...base, cheque_id: String(f.cheque_id ?? "") };
  if (f.forma === "cliente") return { ...base, cliente_id: String(f.cliente_id ?? ""), importe: texto(f.importe) };
  if (f.forma === "echeq") {
    return {
      ...base, importe: texto(f.importe), fecha_pago: f.fecha_pago || "", numero: f.numero || "",
      ...(f.plazo_fijo ? { pf: true, pf_importe: texto(f.plazo_fijo.importe), pf_vence: f.plazo_fijo.vencimiento || "" } : {}),
    };
  }
  return { ...base, cuenta: f.cuenta || "", importe: texto(f.importe) };
}

/** 17/12: el tercero guardado (proveedor del proveedor), como lo muestra el formulario. */
export const terceroParaEditar = (t) => (t?.nombre ? { ter: true, ter_nombre: t.nombre, ter_cuit: t.cuit || "", ter_cbu: t.cbu || "" } : {});

/**
 * 17/12: casilla "Se le paga a un proveedor de A" de una forma de pago, con a
 * quién (nombre, CUIT y CBU opcionales). Baja igual lo que le debemos a A.
 */
export function CampoTercero({ forma, proveedorNombre, onTildar, onCambiar }) {
  const de = proveedorNombre || "el proveedor";
  return (
    <div className="order-last w-full flex flex-col gap-2" data-testid="campo-tercero">
      <label className="flex items-center gap-2 text-[13px] min-h-[44px] cursor-pointer">
        <input type="checkbox" checked={!!forma.ter} onChange={onTildar} aria-label={`Se le paga a un proveedor de ${de}`} />
        👉 Se le paga a un proveedor de {de} (opcional)
      </label>
      {forma.ter && (
        <div className="flex flex-wrap items-end gap-2 pl-6">
          {campo("A quién se le paga", <input className="g-input flex-1 min-w-[180px]" aria-label="A quién se le paga" maxLength={120} placeholder="Nombre" value={forma.ter_nombre || ""} onChange={onCambiar("ter_nombre")} />)}
          {campo("CUIT (opcional)", <input className="g-input w-[140px] font-mono" inputMode="numeric" aria-label="CUIT del tercero" maxLength={13} value={forma.ter_cuit || ""} onChange={onCambiar("ter_cuit")} />)}
          {campo("CBU o alias (opcional)", <input className="g-input w-[200px] font-mono" aria-label="CBU o alias del tercero" maxLength={40} value={forma.ter_cbu || ""} onChange={onCambiar("ter_cbu")} />)}
          <p className="w-full m-0 text-[12px] text-gypi-dim">Sale de nuestra caja o banco y baja lo que le debemos a {de}. A quien se le paga no se le toca la cuenta.</p>
        </div>
      )}
    </div>
  );
}

/** 17/12: saca los campos del tercero del formulario y arma { tercero } para mandar. */
export function terceroParaMandar({ ter, ter_nombre: nombre, ter_cuit: cuit, ter_cbu: cbu, ...f }) {
  return { ...f, ...(ter && FORMAS_CON_TERCERO.includes(f.forma) ? { tercero: { activo: true, nombre: nombre || "", cuit: cuit || "", cbu: cbu || "" } } : {}) };
}

export const FORMA_VACIA = { efectivo: { cuenta: "", importe: "" }, transferencia: { cuenta: "", importe: "" }, echeq: { importe: "", fecha_pago: "", numero: "", pf: false, pf_importe: "", pf_vence: "" }, cheque_tercero: { cheque_id: "" }, cliente: { cliente_id: "", importe: "" } };
