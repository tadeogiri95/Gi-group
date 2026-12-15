// app/components/MoverStock.jsx — 📦 Mover stock: un solo botón para cualquier
// movimiento de stock, en todas las pantallas (plan de canales únicos, S2;
// 07/12). El catálogo y los permisos están en app/lib/moverStock.js.
//
// <BotonMoverStock usuario empresaId contexto={{ sku, ot }} documentos onTanda onHecho />
//   contexto  → lo que ya se sabe en esa pantalla (el artículo, la OT).
//   documentos → solo esos movimientos (si no, todos los que puede el rol).
//   onTanda(tipo) → la pantalla tiene la carga por tanda a mano (Movimientos):
//                se le pide que la abra. Si no, se abre en una ventana.
//   boton(abrir) → para dibujar el botón a medida (la tarjeta del Inicio).
//   atajos    → la oficina ve a la vista 📥 Ingreso y 📤 Consumo (17/11).
//   directo   → abre ese movimiento sin pasar por la lista (la tarjeta de
//               🪚 Placas cortadas del operario, 03/12).
"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import Modal from "./ui/Modal";
import { DOCUMENTOS_STOCK, TIPO_TANDA, documentosStock, esGestionStock } from "../lib/moverStock";

const RetirarMaterial = dynamic(() => import("./RetirarMaterial"), { ssr: false });
const PlacasCortadas = dynamic(() => import("./PlacasCortadas"), { ssr: false });
const ConsumoOt = dynamic(() => import("./ConsumoOt"), { ssr: false });
const ConteoStock = dynamic(() => import("./ConteoStock"), { ssr: false });
const MovimientosStock = dynamic(() => import("./MovimientosStock"), { ssr: false });

/** La lista de movimientos para elegir. */
export function CatalogoStock({ documentos, onElegir }) {
  return (
    <div className="flex flex-col gap-2">
      {documentos.map((id) => {
        const d = DOCUMENTOS_STOCK[id];
        return (
          <button key={id} type="button" onClick={() => onElegir(id)}
            className="flex items-center gap-3 min-h-[56px] px-3 py-2 rounded-[10px] border border-gypi-border bg-gypi-surface text-left cursor-pointer font-body">
            <span aria-hidden="true" className="text-[22px]">{d.icono}</span>
            <span className="flex-1 min-w-0">
              <span className="block text-[15px] font-bold text-gypi-text">{d.nombre}</span>
              <span className="block text-[13px] text-gypi-dim">{d.detalle}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function BotonMoverStock({ usuario, empresaId = null, contexto = {}, documentos = null, onTanda = null, onHecho = null, boton = null, atajos = false, directo = null, children = "📦 Mover stock", className = "g-btn g-btn-primary w-full min-h-[52px] text-[15px] mb-3" }) {
  const [abierto, setAbierto] = useState(false);
  const [doc, setDoc] = useState(null);
  const lista = documentosStock(usuario?.rol, documentos);
  const empresa = empresaId || usuario?.empresa_id || null;
  const cerrar = () => { setAbierto(false); setDoc(null); };
  const listo = () => { cerrar(); onHecho?.(); };

  const elegir = (id) => {
    if (id in TIPO_TANDA && onTanda) {
      cerrar();
      onTanda(TIPO_TANDA[id]);
      return;
    }
    setDoc(id);
  };
  const abrir = () => { setDoc(directo && lista.includes(directo) ? directo : null); setAbierto(true); };
  if (!usuario || !lista.length) return null;

  let ventana = null;
  if (abierto && !doc) {
    ventana = (
      <Modal open onClose={cerrar} title="📦 Mover stock">
        <CatalogoStock documentos={lista} onElegir={elegir} />
      </Modal>
    );
  } else if (doc === "retiro" || doc === "devolucion") {
    ventana = <RetirarMaterial empresaId={empresa} usuario={usuario} skuInicial={contexto.sku || null} otInicial={contexto.ot || null}
      tipoInicial={doc === "devolucion" ? "devolucion" : "consumo"} onClose={listo} />;
  } else if (doc === "placas") {
    ventana = <PlacasCortadas empresaId={empresa} usuario={usuario} onClose={listo} onVolver={() => setDoc(null)} />;
  } else if (doc === "consumo_ot") {
    ventana = <ConsumoOt empresaId={empresa} usuario={usuario} otInicial={contexto.ot || null} onClose={cerrar} onGuardado={onHecho} />;
  } else if (doc === "conteo") {
    ventana = <ConteoStock usuario={usuario} skuInicial={contexto.sku || null} onClose={listo} />;
  } else if (doc && doc in TIPO_TANDA) {
    ventana = (
      <Modal open onClose={listo} title={`${DOCUMENTOS_STOCK[doc].icono} ${DOCUMENTOS_STOCK[doc].nombre}`} grande>
        <MovimientosStock usuario={usuario} tipoInicial={TIPO_TANDA[doc]} articuloInicial={contexto.articulo || null} />
      </Modal>
    );
  }

  const gestion = esGestionStock(usuario?.rol);
  return (
    <>
      {boton ? boton(abrir) : atajos && gestion && onTanda ? (
        <AtajosStock onTanda={onTanda} onMas={abrir} onContar={() => { setDoc("conteo"); setAbierto(true); }} />
      ) : (
        <button type="button" onClick={abrir} className={className}>{children}</button>
      )}
      {ventana}
    </>
  );
}

/**
 * Los botones grandes de la oficina (17/11, pedido de Tadeo: "más a la
 * vista"): 📥 Ingreso y 📤 Consumo, y debajo devolución, ajuste y el resto
 * del catálogo (📦 Más movimientos).
 */
export function AtajosStock({ onTanda, onMas, onContar = null }) {
  return (
    <div className="mb-3">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => onTanda("ingreso")} className="g-btn g-btn-primary min-h-[52px] text-[15px] whitespace-nowrap">📥 Cargar ingreso</button>
        <button type="button" onClick={() => onTanda("consumo")} className="g-btn g-btn-primary min-h-[52px] text-[15px] whitespace-nowrap">📤 Cargar consumo</button>
      </div>
      <div className="flex flex-wrap gap-x-3 mt-1 text-[13px]">
        <button type="button" onClick={() => onTanda("devolucion")} className="min-h-[44px] p-0 bg-transparent border-none font-semibold text-gypi-amber-ink cursor-pointer font-body">↩️ Devolución</button>
        {onContar && <button type="button" onClick={onContar} className="min-h-[44px] p-0 bg-transparent border-none font-semibold text-gypi-amber-ink cursor-pointer font-body">🔢 Contar stock</button>}
        <button type="button" onClick={() => onTanda("ajuste")} className="min-h-[44px] p-0 bg-transparent border-none font-semibold text-gypi-amber-ink cursor-pointer font-body">⚖️ Ajuste de inventario</button>
        <button type="button" onClick={onMas} className="min-h-[44px] p-0 bg-transparent border-none font-semibold text-gypi-amber-ink cursor-pointer font-body">📦 Más movimientos (placas, material de una OT, remito)</button>
      </div>
    </div>
  );
}

export default BotonMoverStock;
