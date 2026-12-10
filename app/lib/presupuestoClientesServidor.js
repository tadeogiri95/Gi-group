// app/lib/presupuestoClientesServidor.js — 🧮 Presupuestero: el cliente sale
// de la agenda (pedido de Tadeo, 10/12; migración 235). Solo servidor.
//
// La agenda es la misma de Finanzas → Personas (personas + proveedores +
// clientes juntos, armarAgenda). Desde el presupuesto:
//   - se elige un cliente (o una persona de la agenda que todavía no es
//     cliente: pasa a serlo);
//   - se da de alta uno nuevo con sus datos. Antes se busca en la agenda
//     igual que el "➕ Nuevo" de Finanzas (buscarEnAgenda): mismo CUIT o
//     mismo nombre → es ese; nombres parecidos → se pregunta.
//   - se corrigen sus datos (CUIT, teléfono, email, dirección, contacto,
//     notas). El nombre no: se corrige en Finanzas → Personas.
//
// Lo usan también las personas del área Diseño (operarios), que con su pase
// no leen la agenda: por eso va con la clave del servidor, filtrando siempre
// por la empresa, y a la pantalla vuelven solo los clientes (no los
// proveedores ni los empleados) con sus datos de contacto.
import { sbGet, sbGetAll, sbPatch, sbPost } from "./sbHelpers";
import { armarAgenda, validarPersona, CAMPOS_PERSONA } from "./finanzasPersonas";
import { buscarEnAgenda, textoParecido } from "./altaPersona";
import { CLAVE_UNIFICADOS, leerPares } from "./finanzasUnificados";

const sinTabla = (err) => /does not exist|42P01|42703|PGRST20[045]|schema cache/.test(String(err?.message));
const leer = (path) => sbGetAll(path, { maxFilas: 20000 }).then((r) => r.data || []).catch((err) => {
  if (sinTabla(err)) return [];
  throw err;
});

/** La agenda entera de la empresa (personas, proveedores y clientes). */
export async function agendaEmpresa(e) {
  const [personas, proveedores, clientes, pares] = await Promise.all([
    leer(`fin_personas?empresa_id=eq.${e}&select=id,nombre,alias,cuit,telefono,email,direccion,contacto,notas,proveedor_id,cliente_id,activo,unido_a&order=nombre.asc,id.asc`),
    leer(`proveedores?empresa_id=eq.${e}&select=id,nombre,cuit,activo&order=nombre.asc`),
    leer(`fin_clientes?empresa_id=eq.${e}&select=id,nombre,cuit,telefono,email,notas,alias,activo,unido_a&order=nombre.asc`),
    sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_UNIFICADOS}&select=valor&limit=1`, { silent: true, fallback: [] }).then((r) => leerPares(r?.[0]?.valor)),
  ]);
  return armarAgenda({ personas, proveedores, clientes, pares });
}

/** Lo que ve la pantalla de un cliente: nombre y datos de contacto. */
export function clienteVisible(e) {
  const out = { clave: e.clave, cliente_id: e.cliente_id || null, nombre: e.nombre };
  for (const c of CAMPOS_PERSONA) out[c] = e[c] || null;
  return out;
}

/**
 * Los que se pueden elegir como cliente: los clientes y las personas de la
 * agenda que todavía no son nada (cargadas a mano o de la hoja PERSONAS).
 * Los proveedores puros y los empleados no aparecen.
 */
export function clientesElegibles(agenda = []) {
  return agenda
    .filter((e) => e.cliente_id || (!e.proveedor_id && !e.empleado_id))
    .map(clienteVisible)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/** El cliente con ese nombre (activo) o uno nuevo. */
async function clienteParaNombre(e, nombre, datos) {
  const limpio = encodeURIComponent(String(nombre).replace(/[%_*,()]/g, ""));
  const [igual] = (await sbGet(`fin_clientes?empresa_id=eq.${e}&nombre=ilike.${limpio}&activo=eq.true&select=id&limit=1`, { silent: true, fallback: [] })) || [];
  if (igual?.id) return Number(igual.id);
  const ahora = new Date().toISOString();
  const [fila] = (await sbPost("fin_clientes", {
    empresa_id: e, nombre: nombre.slice(0, 120), cuit: datos.cuit || null,
    telefono: datos.telefono ? datos.telefono.slice(0, 40) : null, email: datos.email ? datos.email.slice(0, 120) : null,
    created_at: ahora, updated_at: ahora,
  })) || [];
  return fila?.id ? Number(fila.id) : null;
}

/**
 * Guarda los datos en la agenda: el cliente (fin_clientes) y su renglón de
 * persona (fin_personas, con la dirección y lo demás). Sin la migración 180
 * queda solo el cliente.
 */
async function guardarDatos(e, entrada, datos, { pisar }) {
  const ahora = new Date().toISOString();
  // Al elegir uno que ya estaba solo se completa lo que le faltaba; al editar, se pisa
  const nuevos = {};
  for (const c of CAMPOS_PERSONA) {
    if (pisar ? c in datos : datos[c] && !entrada[c]) nuevos[c] = datos[c] || null;
  }
  let clienteId = entrada.cliente_id;
  if (!clienteId) clienteId = await clienteParaNombre(e, entrada.nombre, { ...entrada, ...nuevos });
  if (!clienteId) throw new Error("No se pudo dar de alta el cliente");
  const paraCliente = {};
  if ("cuit" in nuevos) paraCliente.cuit = nuevos.cuit;
  if ("telefono" in nuevos) paraCliente.telefono = nuevos.telefono ? nuevos.telefono.slice(0, 40) : null;
  if ("email" in nuevos) paraCliente.email = nuevos.email ? nuevos.email.slice(0, 120) : null;
  if (Object.keys(paraCliente).length) await sbPatch(`fin_clientes?id=eq.${clienteId}&empresa_id=eq.${e}`, { ...paraCliente, updated_at: ahora });
  // El nombre no se cambia desde acá (lo usan la cuenta corriente y las OT): se corrige en Finanzas → Personas
  const { nombre } = entrada;
  try {
    if (entrada.persona_id) {
      await sbPatch(`fin_personas?id=eq.${entrada.persona_id}&empresa_id=eq.${e}`, { ...nuevos, cliente_id: clienteId, updated_at: ahora });
    } else {
      const [ya] = (await sbGet(`fin_personas?empresa_id=eq.${e}&cliente_id=eq.${clienteId}&select=id&limit=1`, { silent: true, fallback: [] })) || [];
      if (ya?.id) await sbPatch(`fin_personas?id=eq.${ya.id}&empresa_id=eq.${e}`, { ...nuevos, updated_at: ahora });
      else {
        await sbPost("fin_personas", {
          empresa_id: e, nombre, alias: [], cliente_id: clienteId, proveedor_id: entrada.proveedor_id || null,
          ...Object.fromEntries(CAMPOS_PERSONA.map((c) => [c, nuevos[c] ?? entrada[c] ?? null])), created_at: ahora, updated_at: ahora,
        });
      }
    }
  } catch (err) {
    if (!sinTabla(err)) throw err;
  }
  return { ...entrada, ...nuevos, nombre, cliente_id: clienteId };
}

/**
 * Elegir, dar de alta o corregir un cliente.
 * @param {string} e empresa
 * @param {{ clave?: string, datos?: object, es_otro?: boolean, editar?: boolean }} d
 *   clave: el elegido de la lista (o el parecido que dijo que era);
 *   datos: nombre y datos de contacto; editar: pisa los datos del elegido.
 * @returns {Promise<{ status: number, body: object }>}
 */
export async function guardarCliente(e, d = {}) {
  const agenda = await agendaEmpresa(e);
  const elegida = d.clave ? agenda.find((x) => x.clave === String(d.clave)) : null;
  if (d.clave && !elegida) return { status: 404, body: { error: "Ese cliente ya no está en la agenda: volvé a buscarlo" } };
  let datos = {};
  if (d.datos) {
    const { persona, errores } = validarPersona({ nombre: d.datos.nombre || elegida?.nombre, ...d.datos });
    if (errores.length) return { status: 400, body: { error: errores[0], errores } };
    datos = persona;
  }
  if (elegida) {
    const guardado = await guardarDatos(e, elegida, datos, { pisar: !!d.editar });
    return { status: 200, body: { ok: true, cliente: clienteVisible(guardado), ya_estaba: true } };
  }
  if (!datos.nombre) return { status: 400, body: { error: "Falta el nombre." } };
  const { igual, parecidos } = buscarEnAgenda(datos, agenda);
  if (igual) {
    const guardado = await guardarDatos(e, igual, datos, { pisar: false });
    return { status: 200, body: { ok: true, cliente: clienteVisible(guardado), ya_estaba: true } };
  }
  if (parecidos.length && !d.es_otro) {
    return { status: 200, body: { ok: true, preguntar: true, parecidos: parecidos.map((p) => ({ ...clienteVisible(p), texto: textoParecido(p) })) } };
  }
  const nueva = { clave: null, nombre: datos.nombre, persona_id: null, proveedor_id: null, cliente_id: null };
  const guardado = await guardarDatos(e, nueva, datos, { pisar: true });
  return { status: 200, body: { ok: true, cliente: { ...clienteVisible(guardado), clave: `c${guardado.cliente_id}` }, nuevo: true } };
}
