'use client';
// app/components/MemoriaProveedores.jsx — Compras → 🧾 Facturas y listas →
// 🧠 Lo que Gypi recuerda (O1 de la auditoría del 28/11, migración 220).
//
// Cada vez que se elige a mano el artículo de un renglón, Gypi recuerda que
// ese nombre o código de ese proveedor es nuestro artículo, y lo reconoce
// solo en la próxima factura, lista o remito por foto. Acá se ven todas esas
// equivalencias, se cambia el artículo de una mal elegida, se olvida una, o
// se le enseña una nueva sin esperar a la factura (por ejemplo "BISAG.
// CAZOLETA 35" de un proveedor = nuestra bisagra).
import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import BuscadorArticulo from "./ui/BuscadorArticulo";
import { useToast } from "./ui/Toast";
import { confirmar } from "./ui/Confirmador";

const POR_PAGINA = 50;
const nuevaVacia = () => ({ proveedor: "", descripcion: "", codigo: "", articulo: null });

async function pedir(cuerpo, error) {
  const res = await apiFetch("/api/facturas-sueltas", { method: "POST", body: JSON.stringify(cuerpo) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d.error) throw new Error(d.error || error);
  return d;
}

/** Enseñarle a Gypi una equivalencia nueva. */
function Nueva({ articulos, onGuardada, onCancelar }) {
  const toast = useToast();
  const [f, setF] = useState(nuevaVacia);
  const [guardando, setGuardando] = useState(false);
  const cambiar = (campo) => (e) => setF((x) => ({ ...x, [campo]: e.target.value }));
  const guardar = async () => {
    setGuardando(true);
    try {
      await pedir({ accion: "recordar", proveedor: f.proveedor, descripcion: f.descripcion, codigo: f.codigo, sku: f.articulo?.sku || "" }, "No se pudo guardar");
      toast.success("✅ Gypi lo va a reconocer en la próxima factura de ese proveedor");
      onGuardada();
    } catch (e) {
      toast.error(e.message);
    }
    setGuardando(false);
  };
  return (
    <div className="p-2.5 rounded-xl border border-gypi-border bg-gypi-surface mb-2 flex flex-col gap-2">
      <label className="text-xs text-gypi-dim">Proveedor
        <input className="g-input w-full text-[13px] mt-1" value={f.proveedor} onChange={cambiar("proveedor")} placeholder="Como figura en sus facturas" />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-gypi-dim">Cómo lo llama el proveedor
          <input className="g-input w-full text-[13px] mt-1" value={f.descripcion} onChange={cambiar("descripcion")} placeholder="Ej.: BISAG. CAZOLETA 35" />
        </label>
        <label className="text-xs text-gypi-dim">Su código (si tiene)
          <input className="g-input w-full text-[13px] mt-1" value={f.codigo} onChange={cambiar("codigo")} placeholder="Opcional" />
        </label>
      </div>
      <div className="text-xs text-gypi-dim">Nuestro artículo: {f.articulo ? <b className="text-gypi-text">{f.articulo.sku} · {f.articulo.nombre}</b> : "elegilo abajo"}</div>
      <BuscadorArticulo articulos={articulos} etiqueta="Nuestro artículo" max={8} onElegir={(a) => setF((x) => ({ ...x, articulo: a }))} placeholder="Buscar artículo del MRP por nombre o código" />
      <div className="flex gap-2">
        <button type="button" onClick={guardar} disabled={guardando} className="g-btn g-btn-primary">{guardando ? "Guardando…" : "Guardar"}</button>
        <button type="button" onClick={onCancelar} className="g-btn g-btn-secondary">Cancelar</button>
      </div>
    </div>
  );
}

function Renglon({ m, articulos, onCambio }) {
  const toast = useToast();
  const [cambiando, setCambiando] = useState(false);
  const elegir = async (a) => {
    try {
      await pedir({ accion: "recordar", proveedor: m.proveedor_clave, [m.tipo === "codigo" ? "codigo" : "descripcion"]: m.clave, sku: a.sku }, "No se pudo cambiar");
      toast.success(`✅ Ahora es ${a.sku}`);
      setCambiando(false);
      onCambio();
    } catch (e) {
      toast.error(e.message);
    }
  };
  const olvidar = async () => {
    if (!(await confirmar(`¿Olvidar que "${m.clave}" de ${m.proveedor_clave} es ${m.sku}? En la próxima factura ese renglón va a quedar en Sin asociar hasta que lo elijas.`, { titulo: "Olvidar", boton: "Olvidar" }))) return;
    try {
      await pedir({ accion: "olvidar", proveedor_clave: m.proveedor_clave, tipo: m.tipo, clave: m.clave }, "No se pudo olvidar");
      toast.success("Listo, Gypi lo olvidó");
      onCambio();
    } catch (e) {
      toast.error(e.message);
    }
  };
  return (
    <li className="p-2.5 rounded-xl border border-gypi-border bg-gypi-surface">
      <div className="text-xs text-gypi-dim">{m.proveedor_clave} · {m.tipo === "codigo" ? "por su código" : "por su nombre"}</div>
      <div className="text-[14px]"><b>“{m.clave}”</b> → {m.sku}{m.articulo ? ` · ${m.articulo}` : <span className="text-gypi-red"> (ya no está en el MRP)</span>}</div>
      <div className="flex gap-3">
        <button type="button" onClick={() => setCambiando((c) => !c)} className="min-h-[44px] bg-transparent border-none cursor-pointer text-xs text-gypi-amber-ink underline p-0">{cambiando ? "Cancelar" : "Cambiar artículo"}</button>
        <button type="button" onClick={olvidar} className="min-h-[44px] bg-transparent border-none cursor-pointer text-xs text-gypi-red underline p-0">Olvidar</button>
      </div>
      {cambiando && <BuscadorArticulo articulos={articulos} etiqueta={`Artículo para "${m.clave}"`} max={8} onElegir={elegir} placeholder="Buscar artículo del MRP por nombre o código" />}
    </li>
  );
}

export default function MemoriaProveedores({ articulos }) {
  const [datos, setDatos] = useState(null);
  const [texto, setTexto] = useState("");
  const [paginas, setPaginas] = useState(1);
  const [nueva, setNueva] = useState(false);
  const [version, setVersion] = useState(0);
  const recargar = () => setVersion((v) => v + 1);

  useEffect(() => {
    let vivo = true;
    apiFetch("/api/facturas-sueltas?vista=memoria")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (vivo) setDatos(d); })
      .catch(() => {});
    return () => { vivo = false; };
  }, [version]);

  const filtradas = useMemo(() => {
    const t = texto.trim().toLowerCase();
    const lista = datos?.memoria || [];
    return t ? lista.filter((m) => [m.proveedor_clave, m.clave, m.sku, m.articulo].some((v) => String(v || "").toLowerCase().includes(t))) : lista;
  }, [datos, texto]);
  const visibles = filtradas.slice(0, paginas * POR_PAGINA);

  if (datos?.falta_migracion) return <div role="alert" className="p-3 rounded-[10px] bg-gypi-red/10 text-gypi-red text-[14px]">{datos.falta_migracion}</div>;
  if (!datos?.ok) return <div className="text-[13px] text-gypi-dim">Cargando…</div>;
  return (
    <div>
      <div className="text-xs text-gypi-dim mb-2">Cómo llama cada proveedor a nuestros artículos. Gypi lo usa para reconocer solo los renglones de facturas, listas y remitos por foto. Se aprende cada vez que elegís un artículo en Sin asociar.</div>
      {nueva
        ? <Nueva articulos={articulos} onGuardada={() => { setNueva(false); recargar(); }} onCancelar={() => setNueva(false)} />
        : <button type="button" onClick={() => setNueva(true)} className="g-btn g-btn-secondary mb-2">➕ Enseñarle una equivalencia</button>}
      {datos.memoria.length === 0 ? (
        <div className="text-[13px] text-gypi-dim">Todavía no recuerda nada: elegí artículos en Sin asociar o enseñale una equivalencia.</div>
      ) : (
        <>
          <input aria-label="Buscar en lo que Gypi recuerda" className="g-input w-full text-[13px] mb-2" value={texto} onChange={(e) => { setTexto(e.target.value); setPaginas(1); }} placeholder="Buscar por proveedor, nombre, código o artículo" />
          <div className="text-xs text-gypi-dim mb-1.5">{filtradas.length} equivalencia(s){filtradas.length !== datos.memoria.length ? ` de ${datos.memoria.length}` : ""}.</div>
          <ul className="list-none m-0 p-0 flex flex-col gap-1.5">
            {visibles.map((m) => <Renglon key={`${m.proveedor_clave}|${m.tipo}|${m.clave}`} m={m} articulos={articulos} onCambio={recargar} />)}
          </ul>
          {filtradas.length > visibles.length && (
            <button type="button" onClick={() => setPaginas((p) => p + 1)} className="g-btn g-btn-secondary mt-2">Ver {Math.min(POR_PAGINA, filtradas.length - visibles.length)} más</button>
          )}
        </>
      )}
    </div>
  );
}
