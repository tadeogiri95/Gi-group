// app/lib/finanzasLibro.js — Finanzas, parte F2c: Gypi alimenta el libro
// contable (Google Sheets). Sin migración: la clave del script va en
// config_sistema ("finanzas_libro"), como la planilla MRP y el Plan de trabajo.
//
// Un script de Apps Script en el libro le pide a Gypi cada 15 minutos lo que
// se cargó acá y lo deja en las hojas, como si se hubiera cargado a mano:
//   - T-OPERACIONES: cada operación de Gypi es un renglón con
//     referencia_externa "GY-F-<id>". Las cuentas van por nombre en
//     cuenta_debe_override / cuenta_haber_override (el libro las busca en
//     dim_plan_cuentas). Si la operación cambia (otro tipo), se reescribe; si
//     se anula, el renglón se borra. Los saldos iniciales no se mandan: salieron
//     del libro.
//   - R-CHEQUES: cada cheque cargado en Gypi es un renglón con id_op_origen
//     "GY-C-<id>" y el estado como lo usa el libro (ACTIVO, ENTREGADO, PAGADO,
//     RECHAZADO). Los que se copiaron del libro no se repiten: solo se les
//     actualiza el estado y "ENTREGADO A" (se buscan por el número de renglón).
// Las fórmulas del libro (Total, mes, cuentas finales, flujo) se copian del
// renglón de arriba: el script nunca escribe encima de una fórmula.
//
// Libro como copia completa de Gypi (19/11, pedido de Tadeo: "Gypi es el único
// lugar donde se carga"). Cuando el Dueño lo pide (Configuración → Pasar Gypi
// al libro), espejo_completo_at queda en config_sistema y:
//   - también se mandan lo que vino del libro y los saldos iniciales, para que
//     al corregirlos en Gypi el libro se entere;
//   - el script reescribe T-OPERACIONES entera una sola vez: antes deja una
//     copia de respaldo (hoja que termina en "_bk_espejo_"), agrega todo lo de
//     Gypi en orden de fecha con las fórmulas del libro y borra los renglones
//     de antes;
//   - el Histórico del libro ya no se vuelve a pasar (pisaría lo de Gypi).
//   - E2 (auditoría 04/12): T-OPERACIONES y R-CHEQUES quedan protegidas en
//     modo "solo advertencia" (gypiLibroSoloLectura_): a mano se puede, pero
//     Google avisa antes. Gypi queda como único libro desde esa fecha.
// Siempre: la entidad de un cobro es el cliente elegido (no solo el nombre
// escrito) y las operaciones en dólares llevan su tipo de cambio.
export { generarClave, empresaDeClave, claveValida } from "./planillaMrp";
export { scriptLibro } from "./finanzasLibroScript";

export const CLAVE_LIBRO_FIN = "finanzas_libro";
export const PREFIJO_OPERACION = "GY-F-";
export const PREFIJO_CHEQUE = "GY-C-";

const TIPO_LIBRO = {
  echeq_diferido: "E-CHEQ PAGO DIFERIDO",
  echeq_comun: "E-CHEQ COMÚN",
  cheque_diferido: "CHEQUE PAGO DIFERIDO",
  cheque_fisico: "CHEQUE FÍSICO",
};
const ESTADO_LIBRO = {
  pendiente: "ACTIVO", en_cartera: "ACTIVO", entregado: "ENTREGADO",
  debitado: "PAGADO", depositado: "PAGADO", rechazado: "RECHAZADO", anulado: "ANULADO",
};

const n2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const txt = (v, max = 500) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const fechaAr = (iso) => (iso ? new Date(new Date(iso).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10) : "");
/** Marca de versión: cambia cada vez que la fila cambia en Gypi. */
const version = (x) => String(x.updated_at || x.created_at || "");

/** Estado del cheque como lo escribe el libro. */
export const estadoLibro = (estado) => ESTADO_LIBRO[estado] || String(estado || "").toUpperCase();

/**
 * El renglón de T-OPERACIONES de una operación de Gypi.
 * @returns {{ id: number, v: string, valores: object }}
 */
export function filaOperacion(op, { cuentas = new Map(), proveedores = new Map(), proyectos = new Map(), clientes = new Map() } = {}) {
  const descripcion = [op.descripcion, op.referencia ? `Ref. ${op.referencia}` : null].filter(Boolean).join(" · ");
  return {
    id: op.id,
    v: version(op),
    valores: {
      fecha: op.fecha,
      usuario: txt(op.cargada_por_nombre, 120) || "Gypi",
      tipo: op.tipo,
      // El proveedor o el cliente de la lista; si no, el nombre escrito
      entidad: txt(proveedores.get(Number(op.proveedor_id)) || clientes.get(Number(op.cliente_id)) || op.entidad, 120),
      proyecto: op.proyecto_id ? txt(proyectos.get(Number(op.proyecto_id)), 60) : "",
      centro_costo: txt(op.centro_costo, 60),
      neto: n2(op.neto),
      impuestos: n2((Number(op.iva) || 0) + (Number(op.otros_impuestos) || 0)),
      moneda: op.moneda || "ARS",
      tc: op.moneda === "USD" && Number(op.tipo_cambio) > 0 ? Number(op.tipo_cambio) : "",
      // Por nombre: el libro las convierte a código con dim_plan_cuentas
      debe: cuentas.get(op.cuenta_debe) || op.cuenta_debe,
      haber: cuentas.get(op.cuenta_haber) || op.cuenta_haber,
      descripcion: txt(descripcion),
      referencia: `${PREFIJO_OPERACION}${op.id}`,
      estado: op.estado === "para_revisar" ? "" : "CONFIRMADO",
    },
  };
}

/** El renglón de R-CHEQUES de un cheque cargado en Gypi. */
export function filaCheque(ch, { empresa = "", proveedores = new Map() } = {}) {
  const propio = ch.clase === "propio";
  return {
    id: ch.id,
    v: version(ch),
    valores: {
      fecha_transac: fechaAr(ch.created_at) || ch.fecha_emision || ch.fecha_pago,
      fecha_emision: ch.fecha_emision || "",
      tipo: TIPO_LIBRO[ch.tipo] || "",
      librador: txt(propio ? empresa || ch.librador : ch.librador || ch.recibido_de, 120),
      banco: txt(ch.banco, 60),
      beneficiario: txt(propio ? ch.beneficiario || proveedores.get(Number(ch.proveedor_id)) : ch.beneficiario || empresa, 120),
      numero: txt(ch.numero, 40),
      vencimiento: ch.fecha_pago,
      monto: n2(ch.importe),
      estado: estadoLibro(ch.estado),
      entregado_a: ch.estado === "entregado" ? txt(ch.entregado_a || proveedores.get(Number(ch.proveedor_id)), 120) : "",
      referencia: `${PREFIJO_CHEQUE}${ch.id}`,
    },
  };
}

/**
 * Lo que el script baja al libro.
 * @returns {{ operaciones: object[], cheques: object[], cheques_libro: { ref: string, estado: string, entregado_a: string }[] }}
 */
export function datosParaLibro({ operaciones = [], cheques = [], cuentas = [], proveedores = [], proyectos = [], clientes = [], empresa = "", tiposNuevos = null, cambiosCuentas = null, espejoCompleto = null } = {}) {
  const ctx = {
    cuentas: new Map(cuentas.map((c) => [c.codigo, c.nombre])),
    proveedores: new Map(proveedores.map((p) => [Number(p.id), p.nombre])),
    proyectos: new Map(proyectos.map((p) => [Number(p.id), p.ot])),
    clientes: new Map(clientes.map((c) => [Number(c.id), c.nombre])),
    empresa,
  };
  return {
    operaciones: operaciones
      // Lo que vino del libro (saldos y renglones pasados a Gypi) no vuelve,
      // salvo con el libro como copia completa de Gypi (19/11)
      .filter((op) => !op.anulada_at && (espejoCompleto || (op.origen !== "saldo_inicial" && op.origen !== "libro")))
      .map((op) => filaOperacion(op, ctx)),
    // La reescritura de T-OPERACIONES entera (una vez por versión)
    ...(espejoCompleto ? { espejo_completo: { version: String(espejoCompleto) } } : {}),
    // Los anulados cargados en Gypi no van (si ya estaban, el script los borra)
    cheques: cheques.filter((ch) => ch.origen !== "libro" && ch.estado !== "anulado").map((ch) => filaCheque(ch, ctx)),
    cheques_libro: cheques
      .filter((ch) => ch.origen === "libro" && ch.referencia)
      .map((ch) => ({ ref: String(ch.referencia), estado: estadoLibro(ch.estado), entregado_a: ch.estado === "entregado" ? txt(ch.entregado_a || ctx.proveedores.get(Number(ch.proveedor_id)), 120) : "" })),
    // Los tipos nuevos (parte 2): el script los suma a dim_tipos_op y
    // dim_flujo, y con reescribir = true pasa T-OPERACIONES una vez
    ...(tiposNuevos ? { tipos_nuevos: tiposNuevos } : {}),
    // Los cambios de cuentas aprobados el 11/11 (el script los aplica una vez por versión)
    ...(cambiosCuentas ? { cambios_cuentas: cambiosCuentas } : {}),
  };
}

/**
 * ¿Se puede pasar el libro a copia completa de Gypi? Hace falta que el
 * script ya corra, que el Histórico del libro esté pasado (si no, al
 * reescribir T-OPERACIONES se perderían renglones que Gypi no tiene) y que no
 * queden renglones cargados a mano en el libro sin incorporar ni ignorar.
 * @param {{ cfg: object|null, hayHistorico: boolean }} d
 * @returns {{ ok: boolean, motivo?: string }}
 */
export function requisitosEspejo({ cfg, hayHistorico }) {
  if (!cfg?.hash) return { ok: false, motivo: "Primero conectá el libro: generá el código y pegalo en Apps Script." };
  if (!cfg.ultima_lectura) return { ok: false, motivo: "El script del libro todavía no corrió. Esperá la primera vuelta (hasta 15 minutos)." };
  if (!hayHistorico) return { ok: false, motivo: "Primero pasá el Histórico del libro a Gypi (Configuración → 📚 Histórico del libro): si no, al reescribir el libro se perderían renglones que Gypi no tiene." };
  const pendientes = Number(cfg.manuales?.total) || 0;
  if (pendientes > 0) return { ok: false, motivo: `Hay ${pendientes} ${pendientes === 1 ? "renglón cargado" : "renglones cargados"} a mano en el libro que Gypi no tiene. Incorporalos o ignoralos antes (Contabilidad → Libro de Google).` };
  return { ok: true };
}

const lista = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);

/**
 * Lo que el script cuenta de cada vuelta (12/11), limpio para guardar:
 * errores y avisos como texto, los repetidos que encontró en T-OPERACIONES
 * (renglones sin marca de Gypi iguales al de arriba) y los que borró.
 */
export function estadoValido(d = {}) {
  const repetido = (r) => ({
    fila: Math.trunc(Number(r?.fila)), copias: Math.trunc(Number(r?.copias)), firma: txt(r?.firma, 400),
    fecha: txt(r?.fecha, 30), descripcion: txt(r?.descripcion, 200), total: txt(r?.total, 40),
  });
  const bueno = (r) => r.fila >= 2 && r.copias >= 1 && r.copias <= 5000 && r.firma;
  return {
    errores: lista(d.errores, 10).map((x) => txt(x, 500)).filter(Boolean),
    avisos: lista(d.avisos, 50).map((x) => txt(x, 300)).filter(Boolean),
    repetidos: lista(d.repetidos, 200).map(repetido).filter(bueno),
    borrados: lista(d.borrados, 200).map(repetido).filter(bueno),
  };
}

/** Lo que el script cuenta del respaldo, limpio para guardar. */
export function respaldoValido(d = {}) {
  return {
    nombre: txt(d.nombre, 120), carpeta: txt(d.carpeta, 120), error: txt(d.error, 500),
    bytes: Math.max(0, Math.trunc(Number(d.bytes) || 0)), at: new Date().toISOString(),
  };
}
