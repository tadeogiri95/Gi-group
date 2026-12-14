// app/lib/finanzasBonos.js — Budget, mejora 2 (14/12, pedido de Tadeo): los
// tramos del bono del tablero "Equilibrio y márgenes". Cada tramo dice desde
// qué rentabilidad sobre precio (resultado antes de ganancias ÷ entregas) se
// paga y qué % de las entregas se paga de bono. Se guardan en config_sistema
// "finanzas_resultados" → bonos. Sin nada guardado, los del ejemplo de
// Tadeo: desde 10 % → 0,5 %, desde 15 % → 1 %, desde 20 % → 1,5 %.
// Se paga el tramo más alto alcanzado (no se suman).

export const BONOS_DE_ENTRADA = [
  { rentabilidad: 10, bono: 0.5 },
  { rentabilidad: 15, bono: 1 },
  { rentabilidad: 20, bono: 1.5 },
];
export const MAX_TRAMOS = 8;

const numero = (v) => {
  const n = Number(String(v ?? "").replace(",", ".").trim());
  return String(v ?? "").trim() === "" || !Number.isFinite(n) ? null : n;
};

/** Lo que vino de la pantalla → { bonos } (ordenados) o { error }. */
export function validarBonos(lista) {
  if (lista == null) return { bonos: [] };
  if (!Array.isArray(lista)) return { error: "Los tramos del bono no vinieron bien" };
  const bonos = [];
  for (const t of lista) {
    const vacio = String(t?.rentabilidad ?? "").trim() === "" && String(t?.bono ?? "").trim() === "";
    if (vacio) continue;
    const r = numero(t?.rentabilidad);
    const b = numero(t?.bono);
    if (r == null || r <= 0 || r >= 100) return { error: "La rentabilidad de cada tramo va de 0 a 100 %" };
    if (b == null || b < 0 || b > 100) return { error: "El bono de cada tramo va de 0 a 100 %" };
    if (bonos.some((x) => x.rentabilidad === r)) return { error: `Hay dos tramos desde ${String(r).replace(".", ",")} %` };
    bonos.push({ rentabilidad: Math.round(r * 100) / 100, bono: Math.round(b * 1000) / 1000 });
  }
  if (bonos.length > MAX_TRAMOS) return { error: `Son hasta ${MAX_TRAMOS} tramos` };
  return { bonos: bonos.sort((a, b) => a.rentabilidad - b.rentabilidad) };
}

/** Los tramos que valen: los guardados o, si no hay, los de entrada. */
export function tramosBono(guardados) {
  const v = validarBonos(guardados);
  return v.bonos?.length ? v.bonos : BONOS_DE_ENTRADA;
}
