"use client";
// Reglas de asistencia (tolerancia, bloqueos) y tipos de pedido (R5, U-03).
// Antes estaban dentro de la sección del asistente y quedaban con candado si la empresa no
// tenía el Asistente: sin chat no se podían configurar las tardanzas.
import ReglasAsistencia from "../ReglasAsistencia";
import TiposSolicitudConfig from "../TiposSolicitudConfig";
import { useApagado } from "../../hooks/useApagado";

export default function AsistenciaReglasScreen() {
  // Sin fichaje la tolerancia y los bloqueos no se aplican a nada (N14, auditoría 25/12)
  const sinFichaje = useApagado("fichaje");
  return (
    <div className="px-[18px] pb-[110px] overflow-y-auto flex-1">
      {!sinFichaje && <ReglasAsistencia />}
      <TiposSolicitudConfig />
    </div>
  );
}
