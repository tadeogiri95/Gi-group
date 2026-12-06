// app/lib/avisoMesCerrado.js — F3 de "corregir cualquier registro" (06/12):
// cuando algo que se guarda choca con un mes cerrado (409 con mes_cerrado,
// errorFinanzas en finanzasApi.js), apiFetch avisa con este evento y la
// pantalla ofrece reabrir el mes ahí mismo (components/ReabrirMesAviso.jsx),
// sin tener que ir a Finanzas → Devengamiento.

import { MES } from "./finanzasMeses";

export const EVENTO_MES_CERRADO = "gypi:mes-cerrado";

/** Avisa que el mes ("AAAA-MM") está cerrado. */
export function avisarMesCerrado(mes) {
  if (typeof window === "undefined" || !MES.test(String(mes || ""))) return;
  window.dispatchEvent(new window.CustomEvent(EVENTO_MES_CERRADO, { detail: { mes } }));
}

/** Mira una respuesta (sin consumirla): si es un 409 por mes cerrado, avisa. */
export function revisarMesCerrado(res) {
  if (res?.status !== 409 || typeof res.clone !== "function") return;
  res.clone().json().then((j) => avisarMesCerrado(j?.mes_cerrado)).catch(() => {});
}
