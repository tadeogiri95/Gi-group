// app/lib/puestaEnMarchaServidor.js — Lee los datos de la tarjeta 🚀 Puesta en
// marcha (auditoría 01/01/2027, cambio 3; reglas en app/lib/puestaEnMarcha.js).
// Solo cantidades, con la llave del servidor y siempre filtrado por empresa.
// Lo que falla o pertenece a un módulo apagado queda en null (sin renglón).
import { sbGet, sbGetAll } from "./sbHelpers";
import { requireModuloSesion } from "./accesosServidor";
import { legajosConCelular } from "./recordatorioUsoServidor";
import { CLAVE_AVISO_ESCANEO } from "./termometroUso";
import { CLAVE_PERFIL_APLICADO } from "./perfilServidor";
import { claveModoEsencial } from "./modoEsencial";
import { armarPuestaEnMarcha } from "./puestaEnMarcha";
import { hoyArg } from "./dates";
import { logger } from "./logger";

const prendido = (filas) => filas?.[0]?.valor?.activo === true || filas?.[0]?.valor === true;

export async function leerPuestaEnMarcha(sesion, ahora = new Date()) {
  const e = sesion.empresa_id;
  const puede = async (modulo) => !(await requireModuloSesion(sesion, modulo).catch(() => true));
  const seguro = (nombre, fn) => fn().catch((err) => {
    logger.warn("[puesta-en-marcha] un renglón quedó sin dato", { nombre, error: String(err?.message || err) });
    return null;
  });
  const cfg = (clave) => sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${encodeURIComponent(clave)}&select=valor&limit=1`);
  const [conStock, conFinanzas] = await Promise.all([puede("stock"), puede("finanzas")]);

  const [empleados, celulares, conCelular, aviso12, perfil, esenciales, negativos, cerrados, clientes] = await Promise.all([
    seguro("empleados", () => sbGetAll(`empleados?empresa_id=eq.${e}&activo=eq.true&select=id,legajo,rol&order=id.asc`).then((r) => r.data)),
    seguro("celulares", () => sbGet(`sesiones?empresa_id=eq.${e}&revocada=eq.false&device_info=like.puesto:*&expira_en=gt.${encodeURIComponent(ahora.toISOString())}&select=id`).then((f) => (f || []).length)),
    seguro("avisos", () => legajosConCelular(e)),
    seguro("aviso12", () => cfg(CLAVE_AVISO_ESCANEO).then(prendido)),
    seguro("perfil", () => cfg(CLAVE_PERFIL_APLICADO).then(prendido)),
    seguro("esencial", () => sbGet(`config_sistema?empresa_id=eq.${e}&clave=like.modo_esencial_*&select=clave,valor`)),
    conStock ? seguro("negativos", () => sbGetAll(`articulos_stock?empresa_id=eq.${e}&activo=eq.true&stock=lt.0&select=sku&order=sku.asc`).then((r) => r.data.length)) : null,
    conFinanzas ? seguro("cierre", () => sbGet(`fin_meses_cerrados?empresa_id=eq.${e}&cerrado=eq.true&select=mes`)) : null,
    conFinanzas ? seguro("cuit", () => sbGetAll(`fin_clientes?empresa_id=eq.${e}&activo=eq.true&unido_a=is.null&select=cuit&order=id.asc`).then((r) => r.data)) : null,
  ]);

  const activos = empleados || [];
  const oficina = activos.filter((x) => (x.rol === "gerencial" || x.rol === "administrativo") && x.id !== sesion.empleado_id);
  const conEsencial = new Set((esenciales || []).filter((f) => f.valor === true || f.valor?.activo === true).map((f) => f.clave));
  return armarPuestaEnMarcha({
    celulares,
    avisos: empleados && conCelular ? { con: activos.filter((x) => conCelular.has(String(x.legajo))).length, total: activos.length } : null,
    aviso12,
    perfil,
    esencial: empleados && esenciales ? { con: oficina.filter((x) => conEsencial.has(claveModoEsencial(x.id))).length, total: oficina.length } : null,
    negativos,
    cierre: cerrados ? { cerrados: cerrados.map((f) => f.mes) } : null,
    cuit: clientes ? { con: clientes.filter((c) => String(c.cuit || "").replace(/\D/g, "").length >= 11).length, total: clientes.length } : null,
  }, hoyArg(ahora));
}
