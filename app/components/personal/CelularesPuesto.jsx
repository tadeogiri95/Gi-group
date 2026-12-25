"use client";
// app/components/personal/CelularesPuesto.jsx — 📱 Celular fijo por puesto (U9,
// 25/12), en Equipo → Más acciones: deja ESTE celular en un puesto para que
// los operarios escaneen tocando su nombre, y muestra o quita los activos.
import { useState } from "react";
import { apiFetch } from "../../lib/supabase";
import { reglasPieza } from "../../lib/piezas";
import { fmtDate } from "../../lib/theme";
import { activarPuesto, listarPuestos, quitarPuesto, marcarPuesto } from "../../lib/puestoCliente";
import { useToast } from "../ui/Toast";
import { useConfirm } from "../ui/ConfirmDialog";
import Modal from "../ui/Modal";

export default function CelularesPuesto({ slug, etapas }) {
  const toast = useToast();
  const [confirmar, ConfirmDialog] = useConfirm();
  const [abierto, setAbierto] = useState(false);
  const [celulares, setCelulares] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const puestos = reglasPieza(etapas);

  const abrir = () => {
    setAbierto(true);
    listarPuestos().then(setCelulares).catch((e) => toast.error(e.message));
  };

  const activar = async (p) => {
    if (!(await confirmar(`Este celular va a quedar fijo en ${p.nombre} y se cierra tu sesión en él. Cualquiera que lo tenga va a poder escanear piezas en ${p.nombre}, y nada más.`, { title: `Celular de ${p.nombre}`, confirmLabel: "Dejarlo fijo acá" }))) return;
    setOcupado(true);
    try {
      await activarPuesto(p.codigo);
      const r = await apiFetch("/api/logout", { method: "POST" });
      if (!r.ok) throw new Error("El celular quedó activado, pero no se pudo cerrar tu sesión. Cerrala desde Más.");
      try { sessionStorage.removeItem("gi-session"); } catch { /* sin almacenamiento */ }
      marcarPuesto(slug);
      window.location.assign(`/${slug}/puesto`);
    } catch (e) { toast.error(e.message); setOcupado(false); }
  };

  const quitar = async (c) => {
    if (!(await confirmar(`El celular de ${c.etapa} deja de escanear.`, { title: "Quitar celular", confirmLabel: "Sí, quitar", destructive: true }))) return;
    try {
      await quitarPuesto(c.id);
      setCelulares((l) => l.filter((x) => x.id !== c.id));
    } catch (e) { toast.error(e.message); }
  };

  return (
    <>
      <button onClick={abrir} disabled={!slug} className="g-btn g-btn-secondary w-full text-[14px] font-bold disabled:opacity-50">
        📱 Celular fijo por puesto
      </button>
      {abierto && (
        <Modal open onClose={() => setAbierto(false)} title="Celular fijo por puesto">
          <div className="p-4 overflow-y-auto text-gypi-text">
            <p className="m-0 mb-3 text-[14px] text-gypi-dim">
              Entrá a Gypi desde el celular que va a quedar en la planta y elegí su puesto. Los operarios tocan su nombre y escanean, sin usuario ni clave.
            </p>
            <h4 className="m-0 mb-2 text-[15px] font-bold">Dejar este celular en</h4>
            {puestos.length ? (
              <div className="grid grid-cols-2 gap-2 mb-5">
                {puestos.map((p) => (
                  <button key={p.codigo} onClick={() => activar(p)} disabled={ocupado} className="g-btn g-btn-secondary min-h-[52px] text-[15px] font-bold">
                    {p.icon ? `${p.icon} ` : ""}{p.nombre}
                  </button>
                ))}
              </div>
            ) : <p className="m-0 mb-5 text-[14px] text-gypi-dim">No hay etapas que se escaneen por pieza. Se marcan en Más, Producción, Etapas.</p>}
            <h4 className="m-0 mb-2 text-[15px] font-bold">Celulares activos</h4>
            {!celulares ? <p className="m-0 text-[14px] text-gypi-dim">Cargando…</p>
              : !celulares.length ? <p className="m-0 text-[14px] text-gypi-dim">Todavía no hay ninguno.</p>
                : (
                  <ul className="list-none m-0 p-0">
                    {celulares.map((c) => (
                      <li key={c.id} className="flex items-center gap-2 py-2 border-b border-gypi-border last:border-b-0">
                        <div className="flex-1 min-w-0">
                          <div className="text-[15px] font-bold">{c.etapa}</div>
                          <div className="text-[13px] text-gypi-dim">Desde el {fmtDate(new Date(c.desde))}</div>
                        </div>
                        <button onClick={() => quitar(c)} aria-label={`Quitar el celular de ${c.etapa}`} className="min-h-[44px] px-3 bg-transparent border-none text-[14px] font-bold text-gypi-red cursor-pointer">Quitar</button>
                      </li>
                    ))}
                  </ul>
                )}
            <p className="m-0 mt-3 text-[13px] text-gypi-dim">Si quien lo activó cambia su contraseña, hay que activar el celular de nuevo.</p>
          </div>
        </Modal>
      )}
      {ConfirmDialog}
    </>
  );
}
