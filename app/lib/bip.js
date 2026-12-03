// app/lib/bip.js — "Bip" corto (y una vibración) al leer un código con la
// cámara, para que el operario sepa que leyó sin mirar la pantalla.
// Web Audio: sin archivos de sonido. Si el navegador no deja, no hace nada.

let contexto = null;

/** Toca notas cortas: [frecuencia, duración en s] una detrás de otra. */
function tocar(notas, vibracion) {
  try {
    if (typeof window === "undefined") return;
    navigator.vibrate?.(vibracion);
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    contexto = contexto || new Ctx();
    if (contexto.state === "suspended") contexto.resume?.();
    let t = contexto.currentTime;
    for (const [frecuencia, dur] of notas) {
      const osc = contexto.createOscillator();
      const vol = contexto.createGain();
      osc.type = "square";
      osc.frequency.value = frecuencia;
      vol.gain.setValueAtTime(0.0001, t);
      vol.gain.exponentialRampToValueAtTime(0.2, t + 0.01);
      vol.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(vol).connect(contexto.destination);
      osc.start(t);
      osc.stop(t + dur + 0.01);
      t += dur + 0.06;
    }
  } catch { /* sin sonido */ }
}

export function bip() {
  tocar([[1800, 0.12]], 60);
}

/**
 * 03/12 (operario en el celular, parte 3): el resultado se oye y se siente
 * distinto, para no tener que mirar la pantalla:
 *   verde    → un bip agudo y una vibración corta
 *   amarillo → dos bips medios y dos vibraciones (mirá la pantalla)
 *   rojo     → un tono grave y largo y una vibración larga (no se anotó)
 */
export const SONIDOS_RESULTADO = {
  verde: { notas: [[1800, 0.12]], vibracion: 60 },
  pendiente: { notas: [[1800, 0.12]], vibracion: 60 },
  amarillo: { notas: [[900, 0.1], [900, 0.1]], vibracion: [70, 60, 70] },
  rojo: { notas: [[220, 0.4]], vibracion: [250, 80, 250] },
};

export function sonarResultado(tono) {
  const s = SONIDOS_RESULTADO[tono] || SONIDOS_RESULTADO.verde;
  tocar(s.notas, s.vibracion);
}

/** El mismo código queda a la vista y se lee cada 350 ms: suena una vez por código. */
export const PAUSA_BIP_MS = 2500;

export function debeSonar(ultimo, codigo, ahora = Date.now()) {
  return !ultimo || ultimo.codigo !== codigo || ahora - ultimo.t >= PAUSA_BIP_MS;
}
