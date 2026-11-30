'use client';
// app/components/SaludPlanillaMrp.jsx — 🩺 ¿Anda bien la conexión con la
// planilla MRP? (30/11, B5 del análisis "MRP y Gypi"). Fila cerrada en
// Materiales → Stock con el resumen; abierta, cada chequeo con qué hacer.
// Solo la oficina (gerencial y administrativo). Los cálculos están en
// app/lib/saludPlanillaMrp.js. Desde el 30/11 también avisa si falló la
// lectura de la hoja de necesidades por OT.
import { useCallback, useEffect, useMemo, useState } from "react";
import { sb, sbGetAll } from "../lib/supabase";
import { CLAVE_PLANILLA_MRP } from "../lib/movimientosStock";
import { CLAVE_STOCK_CSV } from "../lib/stock";
import { chequeosVinculo, resumenVinculo, hastaPlanilla, inicioDelMes, DIAS_REVISAR } from "../lib/saludPlanillaMrp";

const ICONO = { ok: "✅", aviso: "⚠️", mal: "🔴" };
const TONO = { ok: "text-gypi-text", aviso: "text-gypi-amber-ink", mal: "text-gypi-red" };

export default function SaludPlanillaMrp({ articulos = [] }) {
  const [datos, setDatos] = useState(null);
  const [abierto, setAbierto] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const [[cfg], [csv]] = await Promise.all([
        sb.get(`config_sistema?clave=eq.${CLAVE_PLANILLA_MRP}&select=valor&limit=1`).then((r) => r || []),
        sb.get(`config_sistema?clave=eq.${CLAVE_STOCK_CSV}&select=valor&limit=1`).then((r) => r || []).catch(() => []),
      ]);
      const planilla = cfg?.valor || null;
      const hasta = hastaPlanilla(planilla);
      const desde = encodeURIComponent(new Date(Date.now() - DIAS_REVISAR * 86400000).toISOString());
      const mes = encodeURIComponent(inicioDelMes());
      const [pend, consumos, sinPrecio, recientes] = await Promise.all([
        hasta === null ? Promise.resolve({ data: [] }) : sbGetAll(`movimientos_stock?id=gt.${hasta}&anulado=eq.false&select=id&order=id.asc`, { maxFilas: 5000 }),
        sbGetAll(`movimientos_stock?tipo=eq.consumo&anulado=eq.false&created_at=gte.${mes}&select=id,ot,notas&order=id.asc`, { maxFilas: 20000 }),
        sbGetAll(`movimientos_stock?tipo=eq.ingreso&anulado=eq.false&precio_unitario=is.null&created_at=gte.${desde}&select=id&order=id.asc`, { maxFilas: 5000 }),
        sbGetAll(`movimientos_stock?anulado=eq.false&created_at=gte.${desde}&select=sku,nombre&order=id.asc`, { maxFilas: 20000 }),
      ]);
      setDatos({
        planilla,
        pendientes: (pend.data || []).length,
        consumosMes: consumos.data || [],
        ingresosSinPrecio: (sinPrecio.data || []).length,
        movimientosRecientes: recientes.data || [],
        necesidades: csv?.valor?.necesidades ? csv.valor.nec_sync || null : null,
      });
    } catch {
      setDatos(null);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const skusActivos = useMemo(() => (articulos.length ? new Set(articulos.map((a) => a.sku)) : null), [articulos]);
  const chequeos = useMemo(() => (datos ? chequeosVinculo({ ...datos, skusActivos }) : []), [datos, skusActivos]);
  if (!datos) return null;
  const { peor, revisar } = resumenVinculo(chequeos);

  return (
    <div className="mb-3">
      <button onClick={() => setAbierto((v) => !v)} aria-expanded={abierto}
        className="w-full min-h-[44px] flex items-center justify-between gap-2 px-3 rounded-[10px] border border-gypi-border bg-gypi-surface text-[13px] font-semibold text-gypi-text cursor-pointer text-left">
        <span>🩺 Conexión con la planilla MRP: <span className={TONO[peor]}>{revisar ? `${ICONO[peor]} ${revisar === 1 ? "1 cosa" : `${revisar} cosas`} para revisar` : "✅ todo bien"}</span></span>
        <span className="text-[12px]">{abierto ? "▲" : "▼"}</span>
      </button>
      {abierto && (
        <ul aria-label="Chequeos de la conexión" className="list-none m-0 mt-1.5 p-3 flex flex-col gap-2 bg-gypi-surface rounded-[10px] border border-gypi-border text-[13px] leading-snug">
          {chequeos.map((c) => (
            <li key={c.id}>
              <div className={`font-semibold ${TONO[c.estado]}`}>{ICONO[c.estado]} {c.texto}</div>
              {c.detalle && <div className="text-gypi-dim mt-0.5">{c.detalle}</div>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
