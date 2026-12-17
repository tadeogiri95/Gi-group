'use client';
// app/components/FinanzasRepetidosLibro.jsx — A6 de la auditoría del 17/12:
// "📚 Cargado en el libro y también en Gypi", en Finanzas → 📆 Devengamiento,
// debajo de "Asientos para ordenar". Reglas en app/lib/finanzasRepetidosLibro.js;
// datos de /api/finanzas/repetidos-libro.
//
// Cada pareja muestra el renglón del libro y la operación de Gypi. Salidas:
// 🗑 Anular la copia del libro (queda lo de Gypi) o "No es lo mismo". Se
// pueden tildar varias y anularlas juntas. Cuando no queda ninguna y el libro
// todavía manda, ofrece pasarlo a copia de Gypi (solo para mirar).
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { plata } from "../lib/finanzasOperaciones";
import { origenGypi } from "../lib/finanzasRepetidosLibro";
import { EspejoCompleto } from "./FinanzasLibroScript";
import { confirmar } from "./ui/Confirmador";
import { useToast } from "./ui/Toast";

const A_LA_VISTA = 5;
const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");

async function postJson(url, body) {
  const res = await apiFetch(url, { method: "POST", body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || "No se pudo guardar");
  return d;
}

/** Un renglón: fecha, qué es y qué cuentas mueve. */
function Lado({ titulo, o }) {
  const detalle = [o.tipo, o.entidad, o.descripcion].filter(Boolean).join(" · ");
  return (
    <p className="m-0 text-[13px] text-gypi-text">
      <b>{titulo}</b> <span className="font-mono">{fechaCorta(o.fecha)}</span>{detalle ? ` · ${detalle}` : ""}
      <span className="block text-[12px] text-gypi-dim">{o.debe || "—"} → {o.haber || "—"}</span>
    </p>
  );
}

function Pareja({ p, elegida, onElegir, onAnular, onAnularGypi, onNoEs, ocupado }) {
  return (
    <li className="rounded-lg border border-gypi-border bg-gypi-surface p-2 flex flex-col gap-1.5">
      <div className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" aria-label={`Anular la copia del libro de ${plata(p.importe, p.moneda)}`} checked={elegida} onChange={onElegir} disabled={ocupado} />
        <div className="flex-1 min-w-0 flex flex-col gap-1">
          <b className="text-[14px] text-gypi-text">
            {p.nivel === "rojo" ? "🔴" : "🟡"} <span className="font-mono">{plata(p.importe, p.moneda)}</span>
            <span className="font-normal text-[13px] text-gypi-dim"> · {p.nivel === "rojo" ? "mismo día y mismas cuentas" : "fecha o cuentas parecidas"}</span>
          </b>
          <Lado titulo="📚 En el libro:" o={p.libro} />
          <Lado titulo={`✅ En Gypi (${origenGypi(p.gypi.origen)}):`} o={p.gypi} />
          {!p.mismas_cuentas && (
            <p className="m-0 text-[12px] text-gypi-dim">Coincide una sola cuenta: fijate cuál está bien imputada antes de anular la otra.</p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="g-btn g-btn-primary min-h-[44px] flex-1" disabled={ocupado} onClick={onAnular}>🗑 Anular la copia del libro</button>
        {p.gypi.se_anula && (
          <button type="button" className="g-btn g-btn-secondary min-h-[44px] flex-1" disabled={ocupado} onClick={onAnularGypi}>Anular la de Gypi</button>
        )}
        <button type="button" className="g-btn g-btn-secondary min-h-[44px] flex-1" disabled={ocupado} onClick={onNoEs}>No es lo mismo</button>
      </div>
    </li>
  );
}

/** La sección entera. Sin parejas: el paso a "libro solo para mirar", o nada. */
export default function FinanzasRepetidosLibro({ onCambio = null }) {
  const toast = useToast();
  const [datos, setDatos] = useState(null);
  const [elegidas, setElegidas] = useState(() => new Set());
  const [verTodas, setVerTodas] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const cargar = useCallback(async () => {
    try {
      const res = await apiFetch("/api/finanzas/repetidos-libro");
      const d = await res.json().catch(() => ({}));
      setDatos(res.ok && Array.isArray(d.parejas) ? d : null);
    } catch {
      setDatos(null);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  if (!datos) return null;
  const parejas = datos.parejas;
  const listo = () => { setElegidas(new Set()); cargar(); onCambio?.(); };

  if (!parejas.length) {
    if (!datos.libro?.conectado || datos.libro?.solo_lectura_at) return null;
    return (
      <section aria-label="Libro solo para mirar" className="flex flex-col gap-2 text-[13px]">
        <p className="m-0 text-gypi-text">✅ No quedan operaciones cargadas en el libro y también en Gypi. Ya podés dejar el libro de Google solo para mirar: desde ahí todo se carga en Gypi.</p>
        <EspejoCompleto cfg={{ hash: true, espejo_completo_at: null }} onCambio={listo} />
      </section>
    );
  }

  const anular = async (lista) => {
    const ids = lista.map((p) => p.libro.id);
    const texto = ids.length === 1
      ? "La copia del libro queda tachada y deja de sumar; lo de Gypi queda como está. Al volver a pasar el histórico no vuelve. ¿Seguimos?"
      : `Se anulan ${ids.length} copias del libro: quedan tachadas y dejan de sumar; lo de Gypi queda como está. Al volver a pasar el histórico no vuelven. ¿Seguimos?`;
    if (!(await confirmar(texto, { titulo: "Anular la copia del libro", boton: "Anular", peligro: true }))) return;
    setOcupado(true);
    try {
      const d = await postJson("/api/finanzas/operaciones", { accion: "anular_varias", ids });
      toast.success(d.anuladas === 1 ? "Listo: se anuló la copia del libro" : `Listo: se anularon ${d.anuladas} copias del libro`);
      listo();
    } catch (e) {
      toast.error(e.message);
    }
    setOcupado(false);
  };
  const anularGypi = async (p) => {
    if (!(await confirmar("Se anula la operación de Gypi y queda la del libro. Queda tachada y deja de sumar. ¿Seguimos?", { titulo: "Anular la de Gypi", boton: "Anular", peligro: true }))) return;
    setOcupado(true);
    try {
      await postJson("/api/finanzas/operaciones", { accion: "anular_varias", ids: [p.gypi.id] });
      toast.success("Listo: se anuló la de Gypi y quedó la del libro");
      listo();
    } catch (e) {
      toast.error(e.message);
    }
    setOcupado(false);
  };
  const noEs = async (p) => {
    setOcupado(true);
    try {
      await postJson("/api/finanzas/repetidos-libro", { accion: "no_es", libro_id: p.libro.id, gypi_id: p.gypi.id });
      toast.success("Listo: no vuelve a aparecer");
      listo();
    } catch (e) {
      toast.error(e.message);
    }
    setOcupado(false);
  };
  const alternar = (clave) => setElegidas((x) => { const n = new Set(x); if (n.has(clave)) n.delete(clave); else n.add(clave); return n; });
  const rojas = parejas.filter((p) => p.nivel === "rojo").map((p) => p.clave);
  const total = parejas.reduce((s, p) => s + (p.moneda === "USD" ? 0 : p.importe), 0);
  const aLaVista = verTodas ? parejas : parejas.slice(0, A_LA_VISTA);
  const marcadas = parejas.filter((p) => elegidas.has(p.clave));
  return (
    <section aria-label="Cargado en el libro y también en Gypi" className="rounded-lg border border-gypi-amber/40 bg-gypi-amber/10 p-3 flex flex-col gap-2">
      <b>📚 Cargado en el libro y también en Gypi ({parejas.length})</b>
      <p className="m-0 text-[13px] text-gypi-text">
        {parejas.length === 1 ? "Esta operación parece estar" : "Estas operaciones parecen estar"} dos veces: una copiada del libro de Google y otra cargada en Gypi
        {total > 0 ? ` (${plata(total, "ARS")} de más)` : ""}. Anulá la copia del libro y queda la de Gypi. 🔴 = mismo día y mismas cuentas; 🟡 = revisala antes.
      </p>
      {rojas.length > 0 && rojas.some((k) => !elegidas.has(k)) && (
        <button type="button" className="g-btn g-btn-secondary min-h-[44px] self-start" onClick={() => setElegidas((x) => new Set([...x, ...rojas]))}>
          ☑ Tildar las 🔴 ({rojas.length})
        </button>
      )}
      <ul className="list-none m-0 p-0 flex flex-col gap-2">
        {aLaVista.map((p) => (
          <Pareja key={p.clave} p={p} elegida={elegidas.has(p.clave)} ocupado={ocupado}
            onElegir={() => alternar(p.clave)} onAnular={() => anular([p])} onAnularGypi={() => anularGypi(p)} onNoEs={() => noEs(p)} />
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {parejas.length > A_LA_VISTA && (
          <button type="button" className="g-btn g-btn-secondary min-h-[44px]" onClick={() => setVerTodas((v) => !v)}>
            {verTodas ? "Ver menos" : `Ver todas (${parejas.length})`}
          </button>
        )}
        {marcadas.length > 0 && (
          <>
            <button type="button" className="g-btn g-btn-primary min-h-[44px]" disabled={ocupado} onClick={() => anular(marcadas)}>
              🗑 Anular {marcadas.length === 1 ? "1 copia" : `${marcadas.length} copias`} del libro
            </button>
            <button type="button" className="g-btn g-btn-secondary min-h-[44px]" disabled={ocupado} onClick={() => setElegidas(new Set())}>☐ Destildar</button>
          </>
        )}
      </div>
    </section>
  );
}
