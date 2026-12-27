// app/components/personal/ModalesPersonal.jsx — importar CSV, dar de baja,
// códigos y PIN de Equipo → Personal (salieron de gestion_personal_screen.jsx
// en la auditoría 24/12, C1).
import { useState } from "react";
import { imprimirTarjetas, linkPersonal } from "../../lib/tarjetasQR";
import { Tag } from "../ui";
import { tieneModulo } from "../../lib/modulos";
import { useEscape } from "../../hooks/useEscape";
import { AMBER, GREEN, RED, CYAN, capitalizarNombre } from "./comun";

/* ═══ MODAL CSV PREVIEW ═══ */
export function ModalCSVPreview({ filas, divisiones, onClose, onConfirm, saving, progreso }) {
  useEscape(onClose);
  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Vista previa CSV">
      <div onClick={onClose} className="absolute inset-0 bg-black/60" />
      <div className="relative w-full max-w-[460px] bg-gypi-bg rounded-t-[20px] px-[18px] pt-5 pb-[30px] max-h-[85vh] overflow-y-auto border border-gypi-border">
        <div className="w-9 h-1 rounded-sm bg-gypi-mute mx-auto mb-4" aria-hidden="true" />
        <h3 className="m-0 mb-1 font-heading text-lg font-bold text-gypi-text">Vista previa CSV</h3>
        <p className="text-xs text-gypi-dim mb-3.5">{filas.length} empleados detectados. Revisá y confirmá.</p>

        <div className="max-h-[320px] overflow-y-auto mb-3.5 border border-gypi-border rounded-[10px]">
          {filas.slice(0, 100).map((r, i) => {
            const divInfo = divisiones.find(d => d.id === r.division);
            const sinLegajo = !/^\d+$/.test(String(r.legajo || "").trim());
            return (
              <div key={i} className="p-2.5 text-xs" style={{ borderBottom: i < Math.min(filas.length, 100) - 1 ? "1px solid var(--color-border)" : "none" }}>
                <div className="flex gap-2 items-center">
                  <span className="font-mono font-bold min-w-[60px] text-xs" style={{ color: sinLegajo ? RED : GREEN }}>{r.legajo || "sin legajo"}</span>
                  <span className="flex-1 text-gypi-text truncate">{capitalizarNombre(r.nombre)}</span>
                  {divInfo && r.division && <Tag color={divInfo.color || CYAN}>{divInfo.label}</Tag>}
                  {sinLegajo && <Tag color={RED}>sin legajo</Tag>}
                </div>
              </div>
            );
          })}
          {filas.length > 100 && <div className="p-2.5 text-center text-xs text-gypi-mute">+ {filas.length - 100} mas</div>}
        </div>

        {saving && progreso && <div className="p-2.5 rounded-[10px] text-xs mb-2.5 text-center" style={{ background: `color-mix(in srgb, ${AMBER} 8%, transparent)`, color: AMBER }}>{progreso}</div>}

        <div className="flex gap-2">
          <button onClick={onClose} disabled={saving} className="g-btn g-btn-secondary flex-1" style={{ cursor: saving ? "default" : "pointer" }}>Cancelar</button>
          <button onClick={onConfirm} disabled={saving} className="flex-[2] py-3 rounded-xl border-none text-sm font-bold" style={{ background: saving ? "var(--color-surface)" : GREEN, color: saving ? "var(--color-text-dim)" : "#000", cursor: saving ? "default" : "pointer" }}>
            {saving ? "Importando..." : `Importar ${filas.length} empleados`}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ═══ MODAL CONFIRMAR BAJA ═══ */
export function ModalConfirmarBaja({ empleado, onClose, onConfirm, saving }) {
  useEscape(onClose);
  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Confirmar baja de empleado">
      <div onClick={onClose} className="absolute inset-0 bg-black/60" />
      <div className="relative w-full max-w-[460px] bg-gypi-bg rounded-t-[20px] px-[18px] pt-5 pb-[30px] border border-gypi-border">
        <div className="w-9 h-1 rounded-sm bg-gypi-mute mx-auto mb-4" aria-hidden="true" />
        <h3 className="m-0 mb-2 font-heading text-lg font-bold text-gypi-text">Confirmar baja</h3>
        <p className="text-sm text-gypi-dim mb-4">
          Dar de baja a <strong className="text-gypi-text">{empleado.nombre}</strong> (L-{empleado.legajo})? Se desactiva su cuenta y no va a poder entrar a Gypi.
        </p>
        <div className="flex gap-2">
          <button onClick={onClose} disabled={saving} className="g-btn g-btn-secondary flex-1" style={{ cursor: saving ? "default" : "pointer" }}>Cancelar</button>
          <button onClick={onConfirm} disabled={saving} className="flex-[2] py-3 rounded-xl border-none text-sm font-bold" style={{ background: saving ? "var(--color-surface)" : RED, color: saving ? "var(--color-text-dim)" : "#fff", cursor: saving ? "default" : "pointer" }}>
            {saving ? "Procesando..." : "Dar de baja"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ═══ MODAL CÓDIGOS DE ACCESO ═══ */
// Muestra los códigos de activación recién generados. Se ven UNA sola vez:
// el servidor guarda solo el hash. El empleado los usa en /{slug}/unirse.
function textoCodigo(c, vigencia) {
  return `Hola ${c.nombre}! Para entrar a Gypi abrí este link y elegí tu PIN o tu contraseña: ${c.link || ""}\nTu código: ${c.codigo} (vence en ${vigencia} días)`;
}

export function ModalCodigos({ codigos, vigencia, empresa, onClose }) {
  useEscape(onClose);
  const [copiado, setCopiado] = useState(null);
  const copiar = (clave, texto) => {
    navigator.clipboard?.writeText(texto).then(() => {
      setCopiado(clave);
      setTimeout(() => setCopiado(null), 2000);
    }).catch(() => {});
  };
  const todos = codigos.map(c => `${c.legajo} · ${c.nombre} · ${c.codigo}${c.link ? ` · ${c.link}` : ""}`).join("\n");
  const [errorQR, setErrorQR] = useState("");
  // Tarjetas con el QR del link de activación (ítem 18): escanear = abrir el link con el código
  const conLink = codigos.filter(c => c.link);
  const imprimirQR = () => {
    setErrorQR("");
    imprimirTarjetas({
      titulo: "Códigos de acceso",
      empresa: empresa?.nombre_corto || empresa?.nombre || "",
      tarjetas: conLink.map(c => ({
        nombre: c.nombre,
        detalle: `Legajo ${c.legajo} · Código ${c.codigo}`,
        link: c.link,
        pie: `Escaneá con la cámara del celular y elegí tu PIN de 4 números. Sirve una vez y vence en ${vigencia} días.`,
      })),
    }).catch(e => setErrorQR(e.message));
  };
  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Códigos de acceso">
      <div onClick={onClose} className="absolute inset-0 bg-black/60" />
      <div className="relative w-full max-w-[460px] max-h-[85dvh] overflow-y-auto bg-gypi-bg rounded-t-[20px] px-[18px] pt-5 pb-[30px] border border-gypi-border">
        <div className="w-9 h-1 rounded-sm bg-gypi-mute mx-auto mb-4" aria-hidden="true" />
        <h3 className="m-0 mb-2 font-heading text-lg font-bold text-gypi-text">
          {codigos.length === 1 ? "Código de acceso" : `Códigos de acceso (${codigos.length})`}
        </h3>
        <p className="text-xs text-gypi-dim mb-3">
          Entregá cada código a su empleado (en mano o por WhatsApp). Con el link y el código elige su PIN de 4 números.
          Sirve una sola vez y vence en {vigencia} días. <b>Anotalos ahora: no se pueden volver a ver</b>; si se pierde, generá uno nuevo.
        </p>
        <div className="flex flex-col gap-2 mb-3">
          {codigos.map((c, i) => (
            <div key={`${c.legajo}-${i}`} className="bg-gypi-surface border border-gypi-border rounded-[10px] p-3">
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <div className="text-xs text-gypi-dim truncate">{c.legajo} · {c.nombre}</div>
                  <div className="font-mono text-lg font-bold tracking-[0.15em] text-gypi-text">{c.codigo}</div>
                </div>
                <button onClick={() => copiar(i, textoCodigo(c, vigencia))} className="px-3 py-1.5 rounded-lg border-none text-xs font-bold cursor-pointer" style={{ background: copiado === i ? "rgba(22,163,74,0.10)" : `${CYAN}22`, color: copiado === i ? GREEN : CYAN }}>
                  {copiado === i ? "Copiado" : "Copiar"}
                </button>
                <a href={`https://wa.me/?text=${encodeURIComponent(textoCodigo(c, vigencia))}`} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 rounded-lg text-xs font-bold no-underline" style={{ background: "rgba(22,163,74,0.10)", color: GREEN }}>
                  WhatsApp
                </a>
              </div>
            </div>
          ))}
        </div>
        {conLink.length > 0 && (
          <button onClick={imprimirQR} className="g-btn g-btn-secondary w-full mb-2">
            {conLink.length === 1 ? "Imprimir tarjeta con QR" : `Imprimir tarjetas con QR (${conLink.length})`}
          </button>
        )}
        {errorQR && <div role="alert" className="text-xs text-gypi-red mb-2">{errorQR}</div>}
        {codigos.length > 1 && (
          <button onClick={() => copiar("todos", todos)} className="g-btn g-btn-secondary w-full mb-2">
            {copiado === "todos" ? "Copiados" : "Copiar todos"}
          </button>
        )}
        <button onClick={onClose} className="g-btn g-btn-secondary w-full">Cerrar</button>
      </div>
    </div>
  );
}

/* ═══ MAIN COMPONENT ═══ */
/* ═══ MODAL PIN ASIGNADO (reforma UX R6) ═══ */
// Administración le da un PIN al operario: con su legajo y este PIN ficha en el
// kiosco o entra desde cualquier celular. Se ve una sola vez.
export function ModalPin({ datos, empresa, onClose }) {
  useEscape(onClose);
  const [errorQR, setErrorQR] = useState("");
  const conFichaje = tieneModulo(empresa, "fichaje"); // sin fichaje no hay kiosco (N14)
  const imprimir = () => {
    setErrorQR("");
    imprimirTarjetas({
      titulo: "Acceso a Gypi",
      empresa: empresa?.nombre_corto || empresa?.nombre || "",
      tarjetas: [{
        nombre: datos.nombre,
        detalle: `Legajo ${datos.legajo} · PIN ${datos.pin}`,
        link: linkPersonal(window.location.origin, empresa?.slug || "", datos.legajo),
        pie: `Escaneá con el celular${conFichaje ? " o usá el kiosco" : ""}: legajo + PIN. Guardá esta tarjeta y no la compartas.`,
      }],
    }).catch(e => setErrorQR(e.message));
  };
  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center" role="dialog" aria-modal="true" aria-label="PIN nuevo">
      <div onClick={onClose} className="absolute inset-0 bg-black/60" />
      <div className="relative w-full max-w-[460px] bg-gypi-bg rounded-t-[20px] px-[18px] pt-5 pb-[30px] border border-gypi-border">
        <div className="w-9 h-1 rounded-sm bg-gypi-mute mx-auto mb-4" aria-hidden="true" />
        <h3 className="m-0 mb-1 font-heading text-lg font-bold text-gypi-text">PIN de {datos.nombre}</h3>
        <p className="text-[13px] text-gypi-dim mt-0 mb-4">Legajo {datos.legajo}</p>
        <div className="text-center font-mono text-[44px] font-bold tracking-[0.3em] text-gypi-text bg-gypi-surface border border-gypi-border rounded-2xl py-4 mb-4" aria-label={`PIN ${datos.pin.split("").join(" ")}`}>
          {datos.pin}
        </div>
        <p className="text-[14px] text-gypi-text leading-relaxed mt-0 mb-1">
          Con su <b>legajo y este PIN</b> {conFichaje ? "ficha en el kiosco o " : ""}entra desde cualquier celular.
        </p>
        <p className="text-[13px] text-gypi-dim leading-relaxed mt-0 mb-4">
          <b>Anotalo o imprimilo ahora: no se vuelve a mostrar.</b> El PIN anterior ya no sirve.
        </p>
        <button onClick={imprimir} className="g-btn g-btn-secondary w-full mb-2">Imprimir tarjeta con QR</button>
        {errorQR && <div role="alert" className="text-xs text-gypi-red mb-2">{errorQR}</div>}
        <button onClick={onClose} className="g-btn g-btn-primary w-full">Listo</button>
      </div>
    </div>
  );
}
