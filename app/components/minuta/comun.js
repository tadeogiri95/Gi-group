// app/components/minuta/comun.js — lo que comparten las partes de 📝 Minuta
// (MinutaScreen.jsx).


export const MAX_SUGERENCIAS = 8;
export const OTRO = "__otro";
export const normal = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const fechaCorta = (f) => (f ? `${Number(f.slice(8, 10))}/${Number(f.slice(5, 7))}` : "");
