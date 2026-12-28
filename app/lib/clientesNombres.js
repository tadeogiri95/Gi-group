// app/lib/clientesNombres.js — "¿Quién es este nombre?" (27/12, cambio 7 del
// plan de integración; pedido de Tadeo: "CEVT" es la Cooperativa de
// Electricidad de Venado Tuerto). Sin migración.
//
// Gypi reconoce a un cliente por su nombre exacto (sin mayúsculas, puntos ni
// espacios), un alias o el CUIT. Una sigla, una palabra de menos o un nombre
// cortado quedaban como otro cliente (los de las OT que se traen solos) o como
// un "nombre escrito" suelto en la cuenta corriente, y su saldo partido en
// dos. Acá se juntan esos casos con la propuesta de quién es:
//   - cuit:     el mismo CUIT;
//   - sigla:    "CEVT" son las iniciales de "Cooperativa de Electricidad de
//               Venado Tuerto" (sin "de", "la", "S.A.", …);
//   - palabras: todas las palabras de uno están en el otro, enteras o
//               cortadas ("BAUDRACC" = "BAUDRACCO").
// El Dueño confirma: un nombre suelto pasa a ser alias del cliente; dos
// clientes se unen (el que queda se lleva el nombre del otro como alias).
// "No son el mismo" queda guardado y no se vuelve a preguntar.
import { claveNombre } from "./finanzasProveedores";

export const CLAVE_NO_ES = "clientes_no_es";
export const MAX_NO_ES = 2000;
const VACIAS = new Set(["DE", "DEL", "LA", "LAS", "LOS", "EL", "Y", "E", "EN", "PARA", "POR"]);
const SOCIEDAD = new Set(["SA", "SRL", "SAS", "SACI", "SAIC", "SAC", "SH", "LTDA", "SCA", "SC", "CIA"]);

const sinAcentos = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
/** Las palabras de un nombre, sin "S.A." ni signos ("S.A." → "SA" se saca). */
export function palabrasNombre(s) {
  const t = sinAcentos(s).replace(/\b([A-Z])\.(?=[A-Z]\.)/g, "$1").replace(/\./g, " ");
  return t.split(/[^A-Z0-9Ñ]+/).filter((w) => w && !SOCIEDAD.has(w));
}

/** Las iniciales de las palabras con sentido: "Cooperativa de Electricidad de Venado Tuerto" → "CEVT". */
export function sigla(nombre) {
  return palabrasNombre(nombre).filter((w) => !VACIAS.has(w) && /^[A-Z]/.test(w)).map((w) => w[0]).join("");
}

/** ¿"corto" es la sigla de "largo"? Desde 3 letras y con el largo de al menos 3 palabras. */
export function esSiglaDe(corto, largo) {
  const p = palabrasNombre(corto);
  const k = p.join("");
  if (p.length > 2 || k.length < 3 || k.length > 8 || !/^[A-Z]+$/.test(k)) return false;
  const s = sigla(largo);
  return s.length >= 3 && s === k;
}

/** ¿Todas las palabras del más corto están en el otro (enteras o cortadas, desde 5 letras)? */
export function mismasPalabras(a, b) {
  const x = palabrasNombre(a).filter((w) => !VACIAS.has(w) && w.length >= 3);
  const y = palabrasNombre(b).filter((w) => !VACIAS.has(w) && w.length >= 3);
  if (!x.length || !y.length) return false;
  const [corto, largo] = x.length <= y.length ? [x, y] : [y, x];
  if (!corto.some((w) => w.length >= 4)) return false;
  const igual = (p, q) => p === q || (p.length >= 5 && q.startsWith(p)) || (q.length >= 5 && p.startsWith(q));
  return corto.every((w) => largo.some((q) => igual(w, q)));
}

const cuitDe = (c) => String(c?.cuit || "").replace(/\D/g, "");
const nombresDe = (c) => [c.nombre, ...(Array.isArray(c.alias) ? c.alias : [])].filter(Boolean);

/** Por qué dos nombres (o un nombre y un cliente) serían el mismo, o null. */
export function porQue(nombre, cliente, cuit = "") {
  if (cuit && cuit.length === 11 && cuit === cuitDe(cliente)) return "cuit";
  for (const n of nombresDe(cliente)) {
    if (claveNombre(n) === claveNombre(nombre)) return null; // ya lo reconoce
    if (esSiglaDe(nombre, n) || esSiglaDe(n, nombre)) return "sigla";
  }
  for (const n of nombresDe(cliente)) if (mismasPalabras(nombre, n)) return "palabras";
  return null;
}

export const POR_QUE = { cuit: "mismo CUIT", sigla: "es la sigla", palabras: "mismas palabras" };
const ORDEN = { cuit: 0, sigla: 1, palabras: 2 };

/** La clave de "no son el mismo" de un par (en cualquier orden). */
export const claveNoEs = (a, b) => [String(a), String(b)].sort().join("|");

/** El que queda al unir dos clientes: el de nombre más completo (más palabras, más largo). */
export function elQueQueda(a, b) {
  const pa = palabrasNombre(a.nombre).length;
  const pb = palabrasNombre(b.nombre).length;
  if (pa !== pb) return pa > pb ? a : b;
  return String(a.nombre).length >= String(b.nombre).length ? a : b;
}

/**
 * Lo que hay que revisar.
 * @param {{ saldos: { clave, cliente_id, nombre, saldo }[], clientes: object[], noEs?: Set<string>|string[] }} ctx
 *   saldos: los de saldosClientes (los de cliente_id null son nombres escritos sueltos)
 * @returns {{ clave: string, tipo: "suelto"|"repetido", nombre: string, saldo: number, a?: object, candidatos: { cliente: object, por: string }[] }[]}
 */
export function nombresParaRevisar({ saldos = [], clientes = [], noEs = new Set() }) {
  const no = noEs instanceof Set ? noEs : new Set(noEs);
  const vivos = clientes.filter((c) => c.activo !== false && !c.unido_a);
  const out = [];
  // 1. Nombres escritos que no son de ningún cliente
  for (const s of saldos) {
    if (s.cliente_id || !s.nombre) continue;
    const candidatos = vivos.map((c) => ({ cliente: c, por: porQue(s.nombre, c) }))
      .filter((x) => x.por && !no.has(claveNoEs(s.clave, `c${x.cliente.id}`)))
      .sort((x, y) => ORDEN[x.por] - ORDEN[y.por]);
    // Una palabra suelta que está en muchos clientes no dice nada
    if (candidatos.length && candidatos.length <= 3) out.push({ clave: s.clave, tipo: "suelto", nombre: s.nombre, saldo: s.saldo || 0, candidatos });
  }
  // 2. Dos clientes de la lista que serían el mismo
  const vistos = new Set();
  for (const a of vivos) {
    const candidatos = [];
    for (const b of vivos) {
      if (b.id === a.id) continue;
      const k = claveNoEs(`c${a.id}`, `c${b.id}`);
      if (vistos.has(k) || no.has(k)) continue;
      const por = porQue(a.nombre, b, cuitDe(a));
      if (por) { candidatos.push({ cliente: b, por }); vistos.add(k); }
    }
    if (candidatos.length && candidatos.length <= 3) {
      const saldo = saldos.find((s) => s.clave === `c${a.id}`)?.saldo || 0;
      out.push({ clave: `c${a.id}`, tipo: "repetido", nombre: a.nombre, saldo, a, candidatos: candidatos.sort((x, y) => ORDEN[x.por] - ORDEN[y.por]) });
    }
  }
  return out.sort((x, y) => ORDEN[x.candidatos[0].por] - ORDEN[y.candidatos[0].por] || Math.abs(y.saldo) - Math.abs(x.saldo));
}

/** Los "no son el mismo" guardados, limpios. */
export function leerNoEs(valor) {
  const lista = Array.isArray(valor?.pares) ? valor.pares : [];
  return [...new Set(lista.map((x) => String(x).slice(0, 200)).filter((x) => /^[^|]+\|[^|]+$/.test(x)))].slice(-MAX_NO_ES);
}
