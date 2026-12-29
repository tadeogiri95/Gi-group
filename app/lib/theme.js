// ═══════════════════════════════════════════════════════════
// Theme — Colores dinámicos por empresa
// Los colores base se pueden sobreescribir con setColoresEmpresa()
// ═══════════════════════════════════════════════════════════

const _base = {
  bg:"#F7F7F5", surface:"#FFFFFF", surfHi:"#EDEDED", surfLo:"#F0F0EE",
  border:"rgba(0,0,0,0.08)", borderHi:"rgba(0,0,0,0.14)",
  text:"#1A1A1A", dim:"rgba(26,26,26,0.68)", mute:"rgba(26,26,26,0.58)",
  amber:"#F97316", amberText:"#000000", amberS:"rgba(249,115,22,0.10)",
  green:"#16A34A", greenS:"rgba(22,163,74,0.10)",
  red:"#DC2626", redS:"rgba(220,38,38,0.10)",
  cyan:"#0891B2", cyanS:"rgba(8,145,178,0.10)",
  violet:"#7C3AED", violetS:"rgba(124,58,237,0.10)",
};

// Objeto mutable que toda la app importa
export const C = { ..._base };

// WCAG contrast: picks black or white text for maximum readability on a colored bg
export function textOnColor(hex) {
  const h = hex.replace('#', '');
  const r = parseInt(h.substring(0, 2), 16);
  const g = parseInt(h.substring(2, 4), 16);
  const b = parseInt(h.substring(4, 6), 16);
  // Linearize sRGB channels
  const lin = (c) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
  const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  // White text on dark bg, black text on light bg (threshold ~0.18 gives 4.5:1)
  return L > 0.18 ? "#000000" : "#FFFFFF";
}

// Convierte hex a rgba string
function hexToRgba(hex, alpha) {
  const h = hex.replace('#', '');
  const r = parseInt(h.substring(0, 2), 16);
  const g = parseInt(h.substring(2, 4), 16);
  const b = parseInt(h.substring(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

// Genera surface/surfHi/surfLo/border a partir de un color de fondo
function deriveSurfaces(bgHex) {
  const h = bgHex.replace('#', '');
  const r = parseInt(h.substring(0, 2), 16);
  const g = parseInt(h.substring(2, 4), 16);
  const b = parseInt(h.substring(4, 6), 16);
  const lum = (r * 299 + g * 587 + b * 114) / 1000;
  const isLight = lum > 140;
  if (isLight) {
    return {
      surface: "#FFFFFF",
      surfHi: hexToRgba("#000000", 0.06),
      surfLo: hexToRgba("#000000", 0.02),
      border: "rgba(0,0,0,0.08)",
      borderHi: "rgba(0,0,0,0.14)",
    };
  }
  // Dark themes: higher border alpha for WCAG AA visibility
  // Note: borders are supplemental to surface bg differences;
  // full 3:1 would require ~36% alpha which is visually heavy.
  // borderHi raised to 0.25 for interactive focus/hover states.
  return {
    surface: hexToRgba("#ffffff", 0.05),
    surfHi: hexToRgba("#ffffff", 0.10),
    surfLo: hexToRgba("#ffffff", 0.03),
    border: "rgba(255,255,255,0.10)",
    borderHi: "rgba(255,255,255,0.25)",
  };
}

// Genera dim/mute a partir de color de texto (reforma UX R2).
// dim (texto secundario) necesita 4,5 a 1 contra el fondo; mute (marcadores,
// textos grandes) 3 a 1. Se parte de una transparencia y se sube hasta llegar,
// así cada combinación de colores de la empresa queda legible al sol.
const DIM_MIN = 4.6;
const MUTE_MIN = 3.2;

function rgb(hex) {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.substring(i, i + 2), 16));
}
function luminancia([r, g, b]) {
  const lin = (c) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
/** Contraste WCAG entre dos colores [r,g,b]. */
export function contraste(a, b) {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
function alfaMinimo(texto, fondo, desde, minimo) {
  for (let a = desde; a < 1; a = Math.round((a + 0.02) * 100) / 100) {
    const mezcla = texto.map((c, i) => c * a + fondo[i] * (1 - a));
    if (contraste(mezcla, fondo) >= minimo) return a;
  }
  return 1;
}

/**
 * Un color de marca o de estado usado como TEXTO (R4): se mezcla con el color
 * de texto del tema hasta tener 4,5 a 1 contra el fondo. Devuelve un hex.
 * Así el naranja, el amarillo o el verde de la empresa se leen sobre blanco
 * y sobre los temas oscuros.
 */
export function tintaLegible(colorHex, textoHex = C.text, fondoHex = C.bg) {
  const ok = (h) => typeof h === "string" && /^#[0-9A-Fa-f]{6}$/.test(h);
  if (!ok(colorHex)) return colorHex;
  const color = rgb(colorHex);
  const texto = rgb(ok(textoHex) ? textoHex : "#1A1A1A");
  const fondo = rgb(ok(fondoHex) ? fondoHex : "#F7F7F5");
  for (let a = 1; a >= 0; a = Math.round((a - 0.04) * 100) / 100) {
    const mezcla = color.map((c, i) => Math.round(c * a + texto[i] * (1 - a)));
    if (contraste(mezcla, fondo) >= DIM_MIN) return "#" + mezcla.map((c) => c.toString(16).padStart(2, "0")).join("").toUpperCase();
  }
  return textoHex;
}

export function deriveDimMute(textHex, bgHex = "#F7F7F5") {
  const texto = rgb(textHex);
  const fondo = rgb(bgHex);
  const oscuro = (fondo[0] * 299 + fondo[1] * 587 + fondo[2] * 114) / 1000 <= 140;
  const dim = alfaMinimo(texto, fondo, oscuro ? 0.70 : 0.68, DIM_MIN);
  const mute = Math.min(dim, alfaMinimo(texto, fondo, oscuro ? 0.55 : 0.58, MUTE_MIN));
  const [r, g, b] = texto;
  return {
    dim: `rgba(${r},${g},${b},${dim})`,
    mute: `rgba(${r},${g},${b},${mute})`,
  };
}

// Fuente activa en runtime (modificada por setColoresEmpresa)
let _currentFH = `'Bricolage Grotesque', system-ui`;
let _currentFB = `'Geist', system-ui`;

// ═══ Temas preestablecidos ═══
export const THEME_PRESETS = {
  default:     { label: "Gypi Claro",    bg: "#F7F7F5", text: "#1A1A1A", primary: "#F97316", secondary: "#7C3AED" },
  crema:       { label: "Crema",         bg: "#FAF6F1", text: "#2C2216", primary: "#D97706", secondary: "#9333EA" },
  hielo:       { label: "Hielo",         bg: "#F0F4F8", text: "#1E293B", primary: "#2563EB", secondary: "#7C3AED" },
  menta:       { label: "Menta",         bg: "#F0FDF4", text: "#14532D", primary: "#16A34A", secondary: "#0891B2" },
  oscuro:      { label: "Oscuro",        bg: "#0C0A09", text: "#F5F0E8", primary: "#F97316", secondary: "#A78BFA" },
  carbon:      { label: "Carbón",        bg: "#1C1C1E", text: "#F5F5F7", primary: "#0A84FF", secondary: "#BF5AF2" },
  medianoche:  { label: "Medianoche",    bg: "#0D1117", text: "#C9D1D9", primary: "#58A6FF", secondary: "#D2A8FF" },
  industrial:  { label: "Industrial",    bg: "#18181B", text: "#E4E4E7", primary: "#F59E0B", secondary: "#EF4444" },
  // 28/12 (cambio 17): seis temas pensados por uso; todos pasan la prueba de
  // contraste (tests/temas-contraste.test.js). Industrial ya estaba.
  claro:          { label: "Claro",          bg: "#FFFFFF", text: "#111111", primary: "#F97316", secondary: "#7C3AED" },
  ejecutivo:      { label: "Ejecutivo",      bg: "#F5F7FA", text: "#0F172A", primary: "#1E3A8A", secondary: "#B45309" },
  formal:         { label: "Formal",         bg: "#FAFAF7", text: "#1C1917", primary: "#7F1D1D", secondary: "#44403C" },
  nocturno:       { label: "Nocturno",       bg: "#0B1020", text: "#E6E9F2", primary: "#F59E0B", secondary: "#818CF8" },
  alto_contraste: { label: "Alto contraste", bg: "#000000", text: "#FFFFFF", primary: "#FFD400", secondary: "#00E5FF" },
};

// ═══ Tipografías disponibles ═══
export const FONT_OPTIONS = {
  system:    { label: "Sistema",        heading: "system-ui, sans-serif",                         body: "system-ui, sans-serif" },
  bricolage: { label: "Bricolage",      heading: "'Bricolage Grotesque', system-ui",              body: "'Geist', system-ui" },
  inter:     { label: "Inter",          heading: "'Inter', system-ui, sans-serif",                body: "'Inter', system-ui, sans-serif" },
  roboto:    { label: "Roboto",         heading: "'Roboto', system-ui, sans-serif",               body: "'Roboto', system-ui, sans-serif" },
  poppins:   { label: "Poppins",        heading: "'Poppins', system-ui, sans-serif",              body: "'Poppins', system-ui, sans-serif" },
  mono:      { label: "Monoespaciada",  heading: "'Geist Mono', 'JetBrains Mono', monospace",    body: "'Geist Mono', 'JetBrains Mono', monospace" },
};

// Llamar desde page.js cuando se carga la empresa
// Acepta objeto con todas las propiedades o solo (primario, secundario) para backward compat
export function setColoresEmpresa(primarioOrObj, secundario) {
  // Modo legacy: setColoresEmpresa("#hex", "#hex")
  if (typeof primarioOrObj === "string") {
    return setColoresEmpresa({
      color_primario: primarioOrObj,
      color_secundario: secundario,
    });
  }

  const d = primarioOrObj || {};
  const isHex = (v) => v && /^#[0-9A-Fa-f]{6}$/.test(v);

  // Aplicar preset primero si viene
  if (d.theme_preset && THEME_PRESETS[d.theme_preset]) {
    const p = THEME_PRESETS[d.theme_preset];
    C.bg = p.bg;
    C.text = p.text;
    C.amber = p.primary;
    C.amberText = textOnColor(p.primary);
    C.amberS = hexToRgba(p.primary, 0.14);
    C.violet = p.secondary;
    C.violetS = hexToRgba(p.secondary, 0.12);
    Object.assign(C, deriveSurfaces(p.bg));
    Object.assign(C, deriveDimMute(p.text, p.bg));
  }

  // Sobreescribir con valores individuales si vienen
  if (isHex(d.color_primario)) {
    C.amber = d.color_primario;
    C.amberText = textOnColor(d.color_primario);
    C.amberS = hexToRgba(d.color_primario, 0.14);
  }
  if (isHex(d.color_secundario)) {
    C.violet = d.color_secundario;
    C.violetS = hexToRgba(d.color_secundario, 0.12);
  }
  if (isHex(d.color_fondo)) {
    C.bg = d.color_fondo;
    Object.assign(C, deriveSurfaces(d.color_fondo));
  }
  if (isHex(d.color_texto)) {
    C.text = d.color_texto;
    Object.assign(C, deriveDimMute(d.color_texto, C.bg));
  }

  // Tipografía
  if (d.typography && FONT_OPTIONS[d.typography]) {
    const f = FONT_OPTIONS[d.typography];
    _currentFH = f.heading;
    _currentFB = f.body;
  }

  // Sincronizar CSS variables al DOM para clases Tailwind var()
  if (typeof document !== 'undefined') {
    const s = document.documentElement.style;
    // Backgrounds
    s.setProperty('--color-bg', C.bg);
    s.setProperty('--color-surface', C.surface);
    s.setProperty('--color-surf-hi', C.surfHi);
    s.setProperty('--color-surf-lo', C.surfLo);
    // Borders
    s.setProperty('--color-border', C.border);
    s.setProperty('--color-border-hi', C.borderHi);
    // Text
    s.setProperty('--color-text', C.text);
    s.setProperty('--color-text-dim', C.dim);
    s.setProperty('--color-text-muted', C.dim);
    s.setProperty('--color-text-secondary', C.mute);
    // Brand
    s.setProperty('--color-empresa-primary', C.amber);
    s.setProperty('--color-empresa-primary-text', C.amberText);
    s.setProperty('--color-empresa-primary-ink', tintaLegible(C.amber, C.text, C.bg));
    s.setProperty('--color-empresa-primary-subtle', C.amberS);
    s.setProperty('--color-empresa-secondary', C.violet);
    s.setProperty('--color-empresa-secondary-subtle', C.violetS);
    // Semantic
    s.setProperty('--color-green', C.green);
    s.setProperty('--color-green-subtle', C.greenS);
    s.setProperty('--color-red', C.red);
    s.setProperty('--color-red-subtle', C.redS);
    s.setProperty('--color-cyan', C.cyan);
    s.setProperty('--color-cyan-subtle', C.cyanS);
    // Typography
    s.setProperty('--font-heading', _currentFH);
    s.setProperty('--font-body', _currentFB);
    // Design tokens — radius & shadow (syncables)
    s.setProperty('--radius-sm', '8px');
    s.setProperty('--radius-md', '12px');
    s.setProperty('--radius-lg', '16px');
    s.setProperty('--radius-xl', '20px');

    // Nav: fondo adaptativo — blanco para temas claros, oscuro elevado para temas oscuros
    if (C.bg.startsWith('#') && C.bg.length === 7) {
      const r = parseInt(C.bg.slice(1, 3), 16);
      const g = parseInt(C.bg.slice(3, 5), 16);
      const b = parseInt(C.bg.slice(5, 7), 16);
      const lum = (r * 299 + g * 587 + b * 114) / 1000;
      const navBg = lum > 140
        ? 'rgba(255,255,255,0.95)'
        : `rgba(${Math.min(255, r + 20)},${Math.min(255, g + 20)},${Math.min(255, b + 20)},0.95)`;
      s.setProperty('--color-nav-bg', navBg);
    }
  }
}

// Resetear a colores por defecto
export function resetColores() {
  Object.assign(C, _base);
  _currentFH = FONT_OPTIONS.bricolage.heading;
  _currentFB = FONT_OPTIONS.bricolage.body;
  if (typeof document !== 'undefined') {
    const s = document.documentElement.style;
    s.setProperty('--font-heading', _currentFH);
    s.setProperty('--font-body', _currentFB);
  }
}

// Apuntan al CSS var → el browser resuelve el valor actual sin re-render
export const fH = `var(--font-heading)`;
export const fB = `var(--font-body)`;
export const fM = `var(--font-mono)`;

export const fmtTime = d => d.toLocaleTimeString("es-AR", { hour:"2-digit", minute:"2-digit", hour12:false });
export const fmtDate = d => d.toLocaleDateString("es-AR", { weekday:"long", day:"numeric", month:"long" });
export const fmtDateLong = d => d.toLocaleDateString("es-AR", { weekday:"long", day:"numeric", month:"long", year:"numeric" });

export const DIAS_KEY = ["dom","lun","mar","mie","jue","vie","sab"];

// ═══ Tema por persona (28/12, cambio 16; migración 267; /api/mi-tema) ═══
// Cada persona puede ver Gypi con otro tema: cambia el fondo y el texto, pero
// el color de la marca sigue siendo el de la empresa. Sin tema propio, o con
// uno que ya no existe, queda el de la empresa tal cual.
export const esTemaValido = (tema) => typeof tema === "string" && Object.prototype.hasOwnProperty.call(THEME_PRESETS, tema);

export function conTemaPersonal(empresa, tema) {
  const e = empresa || {};
  if (!esTemaValido(tema)) return e;
  const p = THEME_PRESETS[tema];
  const marca = THEME_PRESETS[e.theme_preset] || THEME_PRESETS.default;
  return {
    ...e, theme_preset: tema, color_fondo: p.bg, color_texto: p.text,
    color_primario: e.color_primario || marca.primary, color_secundario: e.color_secundario || marca.secondary,
  };
}
