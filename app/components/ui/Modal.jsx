'use client';
import { createContext, useContext, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useEscape } from '../../hooks/useEscape';

/**
 * 14/11 (etapa 4 de Finanzas): una ventana que pasa a ser una pantalla del
 * menú (Cuenta por OT, S.O.S, Cliente y proveedor) se muestra en la página,
 * sin fondo oscuro ni cruz. Solo la primera: las ventanas que abre adentro
 * siguen siendo ventanas.
 */
export const ModalEnPagina = createContext(false);

export default function Modal({
  open,
  onClose,
  title,
  children,
  maxWidth,
  closable = true,
  // 11/11 (pedido de Tadeo): formularios largos de Finanzas. En la
  // computadora la ventana es mucho más ancha y alta, para que el formulario
  // vaya en dos columnas y se vea entero; en el celular es la misma de siempre.
  grande = false,
}) {
  const ancho = maxWidth ?? (grande ? 1120 : 480);
  const dialogRef = useRef(null);
  const contentRef = useRef(null);
  const enPagina = useContext(ModalEnPagina);

  useEscape(onClose, open && closable && !enPagina);

  useEffect(() => {
    if (!open || enPagina) return;
    const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
    const handler = (e) => {
      if (e.key !== 'Tab' || !contentRef.current) return;
      const focusable = [...contentRef.current.querySelectorAll(FOCUSABLE)];
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last.focus(); }
      } else {
        if (document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open, enPagina]);

  useEffect(() => {
    if (open && !enPagina) {
      document.body.style.overflow = 'hidden';
      return () => { document.body.style.overflow = ''; };
    }
  }, [open, enPagina]);

  useEffect(() => {
    if (!open || enPagina || !contentRef.current) return;
    const focusable = contentRef.current.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    if (focusable.length > 0) focusable[0].focus();
  }, [open, enPagina]);

  if (!open) return null;

  if (enPagina) {
    return (
      <section aria-label={title || undefined} className="flex-1 overflow-y-auto px-[18px] pb-6">
        {title && <h2 className="m-0 mb-3 text-[17px] font-bold text-gypi-text font-heading">{title}</h2>}
        <ModalEnPagina.Provider value={false}>{children}</ModalEnPagina.Provider>
      </section>
    );
  }

  // 11/11: va al final de la página (portal). Adentro de una tarjeta que se
  // mueve al pasar el mouse o tocarla (card-hover usa transform), un
  // position:fixed queda atrapado en la tarjeta y la ventana se ve cortada.
  const ventana = (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Dialog'}
      className="fixed inset-0 z-[1000] flex items-end justify-center"
    >
      <div
        onClick={closable ? onClose : undefined}
        className="absolute inset-0 bg-black/60 backdrop-blur-[4px] animate-[fadeInFast_0.15s_ease]"
      />

      <div
        ref={contentRef}
        style={{ maxWidth: ancho }}
        className={`modal-content-responsive ${grande ? "modal-grande" : ""} relative w-full max-h-[90dvh] bg-gypi-bg rounded-t-[20px] border border-gypi-border border-b-0 flex flex-col overflow-hidden animate-[slideInUp_0.2s_ease]`}
      >
        {(title || closable) && (
          <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-gypi-border shrink-0 relative">
            <div className="show-mobile-only absolute top-2 left-1/2 -translate-x-1/2 w-9 h-1 rounded-sm bg-gypi-mute" />

            <h2 className="modal-titulo m-0 text-[17px] font-bold text-gypi-text font-heading">{title || ''}</h2>

            {closable && (
              <button
                onClick={onClose}
                aria-label="Cerrar"
                className="w-11 h-11 rounded-lg bg-gypi-surface border-none text-gypi-text cursor-pointer flex items-center justify-center"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            )}
          </div>
        )}

        <div className="modal-cuerpo flex-1 overflow-y-auto px-5 pt-4 pb-6">
          {children}
        </div>
      </div>
    </div>
  );
  return typeof document !== 'undefined' && document.body ? createPortal(ventana, document.body) : ventana;
}
