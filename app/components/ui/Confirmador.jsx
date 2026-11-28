'use client';
// Confirmador — Confirmaciones propias de Gypi (N3, auditoría 28/11).
// Reemplaza a la ventanita del navegador (window.confirm), que en el celular
// se ve fea, dice el nombre de la página y no explica bien qué pasa.
//
// Uso, desde cualquier pantalla:
//   if (!(await confirmar("¿Descartar el remito?", { titulo: "Descartar remito", boton: "Descartar", peligro: true }))) return;
//
// Hay un solo <Confirmador /> en toda la app (app/layout.js). Si no está
// montado (pruebas de una pantalla suelta), usa la ventanita del navegador.
import { useEffect, useState } from 'react';
import Modal from './Modal';

let abrir = null;

/**
 * Pregunta antes de hacer algo. Devuelve una promesa: true si eligió seguir.
 * @param {string} mensaje Qué va a pasar, en palabras simples.
 * @param {{ titulo?: string, boton?: string, peligro?: boolean }} [opciones]
 */
export function confirmar(mensaje, opciones = {}) {
  if (abrir) return abrir(mensaje, opciones);
  if (typeof window !== 'undefined' && typeof window.confirm === 'function') return Promise.resolve(Boolean(window.confirm(mensaje)));
  return Promise.resolve(false);
}

export default function Confirmador() {
  const [pedido, setPedido] = useState(null);

  useEffect(() => {
    abrir = (mensaje, opciones) => new Promise((resolver) => {
      setPedido((anterior) => {
        anterior?.resolver(false); // una pregunta nueva cancela la anterior
        return { mensaje, ...opciones, resolver };
      });
    });
    return () => { abrir = null; };
  }, []);

  if (!pedido) return null;
  const responder = (si) => { pedido.resolver(si); setPedido(null); };
  // Cada renglón del mensaje en su párrafo (los avisos del servidor vienen con \n\n)
  const parrafos = String(pedido.mensaje || '').split(/\n+/).filter(Boolean);

  return (
    <Modal open onClose={() => responder(false)} title={pedido.titulo || 'Antes de seguir'} maxWidth={420}>
      <div role="alertdialog" aria-label={pedido.titulo || 'Antes de seguir'}>
        {parrafos.map((p, i) => <p key={i} className="text-[15px] text-gypi-text leading-relaxed m-0 mb-3">{p}</p>)}
        <div className="flex gap-2.5 mt-5">
          <button type="button" onClick={() => responder(false)}
            className="flex-1 py-3 px-4 rounded-xl border border-gypi-border bg-gypi-surface text-gypi-text text-sm font-semibold font-body cursor-pointer min-h-[48px]">
            Cancelar
          </button>
          <button type="button" onClick={() => responder(true)}
            className={`flex-1 py-3 px-4 rounded-xl border-none text-sm font-bold font-body cursor-pointer min-h-[48px] ${pedido.peligro ? 'bg-gypi-red text-white' : 'bg-gypi-amber text-gypi-on-amber'}`}>
            {pedido.boton || 'Sí, seguir'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
