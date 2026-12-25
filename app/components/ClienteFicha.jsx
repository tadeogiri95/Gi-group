'use client';
// app/components/ClienteFicha.jsx — 📇 La ficha única del cliente (N13,
// auditoría 25/12). La misma ficha desde Comercial → Clientes, Cuentas
// corrientes, Agenda y Cliente y proveedor: datos, OT, presupuestos y, para
// el Dueño (conCuenta), el saldo y los cobros.
//
// Con conCuenta abre la ficha de siempre de Cuentas corrientes, que ahora
// también trae los datos y los presupuestos (se baja recién al abrirla: el
// área Diseño no carga nada de Finanzas). Sin conCuenta no se ve la plata.
import { useState } from "react";
import dynamic from "next/dynamic";
import { Chip, Modal, Spinner } from "./ui";
import { ContactoCliente, OtsCliente, PresupuestosCliente, useDatosCliente } from "./ClienteFichaPartes";
import { FichaCliente as EditarDatos } from "./PresupuestoCliente";

const ClienteFichaCuenta = dynamic(() => import("./ClienteFichaCuenta"), { ssr: false });

function SinCuenta({ clienteId, nombre, onCerrar, onCambio, onVerPresupuestos }) {
  const { datos, error, recargar } = useDatosCliente(clienteId);
  const [vista, setVista] = useState("ots");
  const [editando, setEditando] = useState(false);
  const cliente = datos?.cliente;
  return (
    <Modal open onClose={onCerrar} title={cliente?.nombre || nombre || "Cliente"} maxWidth={720}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        {!datos && !error && <div className="flex justify-center py-6"><Spinner /></div>}
        {datos && (
          <>
            <ContactoCliente cliente={cliente} />
            {cliente.clave && datos.presupuestos && <button type="button" className="g-btn g-btn-secondary self-start" onClick={() => setEditando(true)}>✏ Datos</button>}
            <div className="flex flex-wrap gap-2">
              <Chip active={vista === "ots"} onClick={() => setVista("ots")}>OT ({datos.ots.length})</Chip>
              {datos.presupuestos && <Chip active={vista === "presupuestos"} onClick={() => setVista("presupuestos")}>Presupuestos ({datos.presupuestos.length})</Chip>}
            </div>
            {vista === "ots"
              ? <OtsCliente ots={datos.ots} />
              : <PresupuestosCliente presupuestos={datos.presupuestos} onVer={onVerPresupuestos && (() => onVerPresupuestos(cliente.nombre))} />}
          </>
        )}
      </div>
      {editando && <EditarDatos cliente={cliente} onCerrar={() => setEditando(false)} onListo={() => { setEditando(false); recargar(); onCambio?.(); }} />}
    </Modal>
  );
}

/**
 * @param {{ clienteId: number, nombre?: string, conCuenta?: boolean, onCerrar: () => void, onCambio?: () => void, onVerPresupuestos?: ((nombre: string) => void)|null }} p
 */
export default function ClienteFicha({ conCuenta = false, ...p }) {
  return conCuenta ? <ClienteFichaCuenta {...p} /> : <SinCuenta {...p} />;
}
