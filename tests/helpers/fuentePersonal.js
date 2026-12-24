// tests/helpers/fuentePersonal.js — el código de Equipo → Personal, junto.
// Desde la auditoría 24/12 (C1) la pantalla está partida en
// gestion_personal_screen.jsx y app/components/personal/; las pruebas que
// miran el texto del código leen todo junto.
import { readFileSync } from "node:fs";

const ARCHIVOS = [
  "../../app/gestion_personal_screen.jsx",
  "../../app/components/personal/ModalEmpleado.jsx",
  "../../app/components/personal/ModalesPersonal.jsx",
  "../../app/components/personal/comun.js",
];

export const fuentePersonal = () => ARCHIVOS.map((a) => readFileSync(new URL(a, import.meta.url), "utf8")).join("\n");
