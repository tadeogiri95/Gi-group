// app/lib/clienteFicha.js — 📇 La ficha única del cliente (N13, auditoría
// 25/12). Reglas puras: qué OT y qué presupuestos son de un cliente y cómo se
// muestran. Los datos los trae /api/clientes/ficha.
import { clienteDeOt, indiceClientes } from "./finanzasClientes";
import { partesOt } from "./nombreOt";

/** Los ids que son este cliente: el suyo y los repetidos que se le unieron. */
export function idsDelCliente(id, clientes = []) {
  const indice = indiceClientes(clientes);
  const destino = indice.destino(id);
  return { id: destino, ids: [destino, ...clientes.map((c) => Number(c.id)).filter((x) => x !== destino && indice.destino(x) === destino)] };
}

/** Las filas (OT o presupuestos) de un cliente: por su cliente unido y, si no tiene, por el nombre. */
export function filasDelCliente(filas = [], id, clientes = []) {
  const indice = indiceClientes(clientes);
  return filas.filter((f) => clienteDeOt(f, clientes, indice) === id);
}

const dia = (f) => (f ? String(f).slice(0, 10) : null);

/** Las OT para mostrar: primero las que están en curso, y las más nuevas arriba. */
export function otsParaMostrar(proyectos = []) {
  return proyectos
    .map((p) => {
      const { proyecto, descripcion } = partesOt(p);
      const terminada = p.estado === "cerrado" || !!p.terminado_planilla;
      return { id: Number(p.id), ot: String(p.ot), detalle: [proyecto, descripcion].filter(Boolean).join(" · "), terminada, fecha: terminada ? null : dia(p.fecha_objetivo) };
    })
    .sort((a, b) => Number(a.terminada) - Number(b.terminada) || b.id - a.id);
}

/** "12 OT: 3 en curso y 9 terminadas" */
export function textoOts(ots = []) {
  const terminadas = ots.filter((o) => o.terminada).length;
  const enCurso = ots.length - terminadas;
  if (!ots.length) return "Todavía no tiene OT.";
  return `${ots.length} OT: ${enCurso} en curso y ${terminadas} ${terminadas === 1 ? "terminada" : "terminadas"}`;
}
