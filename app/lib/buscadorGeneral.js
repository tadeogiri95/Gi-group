// app/lib/buscadorGeneral.js — Buscador general (auditoría 04/12, C2): un solo
// lugar para escribir y llegar a una OT, un artículo, un proveedor, una
// persona o una pantalla del menú. En la PC se abre con Ctrl+K (o "/").
// Funciones puras: el componente BuscadorGeneral.jsx trae los datos.

const POR_GRUPO = 5;

/** Texto para comparar: minúsculas, sin acentos ni espacios de más. */
export function normalizar(s) {
  return String(s ?? "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/\s+/g, " ").trim();
}

/** Números de OT sin letra, guiones ni ceros de adelante ("M-7408" ≈ "7408"). */
function numeroOt(s) {
  return normalizar(s).replace(/^[a-z]+[-\s]?/, "").replace(/[-_\s]+/g, "-");
}

/** Puntaje de un texto: 3 empieza igual, 2 alguna palabra empieza, 1 lo contiene, 0 no. */
export function puntaje(valor, q) {
  const v = normalizar(valor);
  if (!q || !v) return 0;
  if (v.startsWith(q)) return 3;
  if (v.split(/[\s\-_./·]+/).some((w) => w.startsWith(q))) return 2;
  if (q.split(" ").every((p) => v.includes(p))) return 1;
  return 0;
}

function mejores(lista, campos, q, armar) {
  return (lista || [])
    .map((x) => ({ x, p: Math.max(0, ...campos.map((c) => (typeof c === "function" ? c(x, q) : puntaje(x?.[c], q)))) }))
    .filter((r) => r.p > 0)
    .sort((a, b) => b.p - a.p)
    .slice(0, POR_GRUPO)
    .map((r) => armar(r.x));
}

/** Las pantallas del menú como una lista plana { label, icono, destino, grupo }. */
export function pantallasDelMenu(grupos = [], secciones = []) {
  const out = [];
  const vistos = new Set();
  for (const g of grupos) {
    for (const it of g.items || []) {
      if (it.bloqueado || vistos.has(it.destino)) continue;
      vistos.add(it.destino);
      out.push({ label: it.label, icono: it.icono, destino: it.destino, grupo: g.titulo || "" });
    }
  }
  for (const s of secciones) {
    if (s.bloqueado) continue;
    const destino = s.pantalla || `config:${s.id}`;
    if (vistos.has(destino)) continue;
    vistos.add(destino);
    out.push({ label: s.label, icono: s.icono, destino, grupo: "Más", detalle: s.detalle });
  }
  return out;
}

/**
 * Resultados agrupados para lo escrito. Cada resultado:
 *   { id, tipo, icono, titulo, detalle, accion }
 * accion: { ir: "pantalla:sección", legajo? } o { param: "qr" | "articulo", valor }.
 * sinFichaje: la empresa apagó el Fichaje; la persona se abre en Equipo (N14).
 * Con menos de 2 letras no busca nada (salvo números de OT).
 */
export function resultadosBusqueda(texto, { ots = [], articulos = [], proveedores = [], empleados = [], pantallas = [], sinFichaje = false } = {}) {
  const q = normalizar(texto);
  if (!q || (q.length < 2 && !/\d/.test(q))) return [];
  const qOt = numeroOt(q);
  const puntajeOt = (o) => {
    const n = numeroOt(o?.ot);
    if (!qOt || !n) return 0;
    if (n === qOt) return 4;
    if (n.startsWith(qOt)) return 3;
    return 0;
  };
  const grupos = [
    {
      titulo: "Pantallas",
      items: mejores(pantallas, ["label", "detalle"], q, (s) => ({
        id: `pantalla:${s.destino}`, tipo: "pantalla", icono: s.icono || "•", titulo: s.label,
        detalle: s.grupo, accion: { ir: s.destino },
      })),
    },
    {
      titulo: "Órdenes de trabajo",
      items: mejores(ots, [(o) => puntajeOt(o), "cliente", "obra", "descripcion"], q, (o) => ({
        id: `ot:${o.ot}`, tipo: "ot", icono: "📋", titulo: `OT ${o.ot}`,
        detalle: [o.cliente, o.obra, o.estado].filter(Boolean).join(" · "), accion: { param: "qr", valor: o.ot },
      })),
    },
    {
      titulo: "Artículos",
      items: mejores(articulos, ["sku", "nombre"], q, (a) => ({
        id: `articulo:${a.sku}`, tipo: "articulo", icono: "📦", titulo: a.nombre || a.sku,
        detalle: [a.sku, a.unidad].filter(Boolean).join(" · "), accion: { param: "articulo", valor: a.sku },
      })),
    },
    {
      titulo: "Proveedores",
      items: mejores(proveedores, ["nombre", "cuit"], q, (p) => ({
        id: `proveedor:${p.id}`, tipo: "proveedor", icono: "🏪", titulo: p.nombre,
        detalle: "Abrir en Compras", accion: { ir: "inventario:compras" },
      })),
    },
    {
      titulo: "Personas",
      items: mejores(empleados, ["nombre", "apodo", (e, qq) => (String(e?.legajo ?? "") === qq ? 4 : 0)], q, (e) => ({
        id: `persona:${e.legajo}`, tipo: "persona", icono: "👤", titulo: e.apodo || e.nombre || `Legajo ${e.legajo}`,
        detalle: [`Legajo ${e.legajo}`, e.division].filter(Boolean).join(" · "), accion: { ir: sinFichaje ? "equipo" : "historial-fichajes", legajo: e.legajo },
      })),
    },
  ];
  return grupos.filter((g) => g.items.length);
}

/** ¿Es el atajo para abrir el buscador? Ctrl+K / Cmd+K, o "/" fuera de un campo. */
export function esAtajoBuscar(e) {
  if (!e) return false;
  const k = String(e.key || "").toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === "k") return true;
  if (k !== "/" || e.ctrlKey || e.metaKey || e.altKey) return false;
  const t = e.target;
  const tag = String(t?.tagName || "").toLowerCase();
  return !(tag === "input" || tag === "textarea" || tag === "select" || t?.isContentEditable);
}
