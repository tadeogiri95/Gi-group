'use client';
// app/components/ClienteFichaCuenta.jsx — La ficha única del cliente con su
// cuenta (N13, auditoría 25/12): abre la ficha de Cuentas corrientes desde
// Comercial, Agenda o Cliente y proveedor, sin pasar por la lista. Lee lo
// mismo que esa pantalla. Solo el Dueño (lo revisa /api/finanzas/clientes).
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { indiceClientes, saldosClientes } from "../lib/finanzasClientes";
import { Modal, Spinner } from "./ui";
import { Ficha } from "./FinanzasClientes";
import { useOtClientes } from "./FinanzasOtClientes";

export default function ClienteFichaCuenta({ clienteId, nombre, onCerrar, onCambio, onVerPresupuestos }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [version, setVersion] = useState(0);
  const otClientes = useOtClientes(true, version);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const res = await apiFetch("/api/finanzas/clientes");
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "No se pudo leer la cuenta del cliente");
        if (vivo) setDatos(d);
      } catch (e) {
        if (vivo) setError(e.message);
      }
    })();
    return () => { vivo = false; };
  }, [version]);

  const cuentasDeu = useMemo(() => new Set(datos?.cuentas_deudores || []), [datos]);
  const saldo = useMemo(() => {
    if (!datos) return null;
    // Si se unió a otro, la ficha del que quedó
    const id = indiceClientes(datos.clientes).destino(clienteId);
    return saldosClientes(datos.operaciones, cuentasDeu, datos.clientes).find((s) => s.cliente_id === id) || null;
  }, [datos, cuentasDeu, clienteId]);
  const cambio = useCallback(() => { setVersion((v) => v + 1); onCambio?.(); }, [onCambio]);

  if (!saldo) {
    return (
      <Modal open onClose={onCerrar} title={nombre || "Cliente"} maxWidth={480}>
        {error ? <p role="alert" className="m-0 text-[14px] text-gypi-red">⚠ {error}</p>
          : datos ? <p className="m-0 text-[14px]">Este cliente ya no está en la lista de clientes.</p>
            : <div className="flex justify-center py-6"><Spinner /></div>}
      </Modal>
    );
  }
  return <Ficha saldo={saldo} datos={datos} cuentasDeu={cuentasDeu} otClientes={otClientes} onCerrar={onCerrar} onCambio={cambio} onVerPresupuestos={onVerPresupuestos} />;
}
