// app/lib/organigramaDibujo.js — Dónde va cada caja del organigrama clásico
// (Tadeo, 21/12): de arriba hacia abajo, cada puesto en la fila de su NIVEL
// (un operario que reporta directo a un supervisor queda en la fila de los
// operarios, con la línea más larga, no a la altura de un coordinador), y los
// puestos sin hijos de la última fila apilados en columna para que el árbol
// entre en la hoja. Devuelve medidas en píxeles para dibujar con cajas y
// líneas (SVG) y achicar todo a la hoja sin cortar nada.

export const CAJA = { w: 150, h: 80 };
const SEP_X = 14; // entre columnas
const SEP_Y = 36; // entre filas (la barra de las líneas va por la mitad)
const SEP_PILA = 8; // entre cajas apiladas
const LOMO = 14; // lugar de la línea vertical de una pila
const MIN_PILA = 3; // desde cuántos hermanos sin hijos se apilan
const DOS_COLUMNAS = 4; // desde cuántos la pila va en dos columnas (lomo al medio)

/** Ancho de una pila de n cajas. */
const anchoPila = (n) => (n >= DOS_COLUMNAS ? 2 * CAJA.w + LOMO : LOMO + CAJA.w);

const filaAlto = CAJA.h + SEP_Y;

/**
 * La fila de cada nivel: el nivel más alto arriba. Solo cuentan los niveles
 * que tienen algún puesto en el árbol.
 * @param {any[]} arbol  de organigrama()
 */
function filasDeNiveles(arbol) {
  const ordenes = new Set();
  const recorrer = (ns) => ns.forEach((n) => {
    if (n.puesto.nivel && Number.isFinite(Number(n.puesto.nivel.orden))) ordenes.add(Number(n.puesto.nivel.orden));
    recorrer(n.hijos);
  });
  recorrer(arbol);
  return new Map([...ordenes].sort((a, b) => b - a).map((o, i) => [o, i]));
}

/**
 * @param {any[]} arbol  de organigrama() (puesto.nivel con orden)
 * @returns {{ ancho: number, alto: number, cajas: { nodo: any, x: number, y: number }[], lineas: string[] }}
 *   lineas: caminos SVG ("M x y V y H x …")
 */
export function dibujarOrganigrama(arbol = []) {
  const filaNivel = filasDeNiveles(arbol);
  // 1) La fila de cada nodo: la de su nivel, pero siempre debajo de su jefe
  const fila = new Map();
  const ponerFila = (n, minimo) => {
    const o = Number(n.puesto.nivel?.orden);
    const f = Math.max(minimo, filaNivel.has(o) ? filaNivel.get(o) : minimo);
    fila.set(n, f);
    n.hijos.forEach((h) => ponerFila(h, f + 1));
  };
  arbol.forEach((n) => ponerFila(n, 0));
  const ultima = Math.max(0, ...fila.values());

  // 2) Los hijos de cada nodo en "columnas": un subárbol, o una pila de
  // hermanos sin hijos de la última fila (si son MIN_PILA o más)
  const columnas = (n) => {
    const hojas = n.hijos.filter((h) => !h.hijos.length && fila.get(h) === ultima);
    const apilar = hojas.length >= MIN_PILA ? new Set(hojas) : new Set();
    const out = [];
    let pila = null;
    for (const h of n.hijos) {
      if (apilar.has(h)) {
        if (!pila) { pila = { pila: [] }; out.push(pila); }
        pila.pila.push(h);
      } else out.push({ nodo: h });
    }
    return out;
  };
  const anchoDe = new Map();
  const medir = (n) => {
    const cols = columnas(n);
    const anchos = cols.map((c) => (c.pila ? anchoPila(c.pila.length) : medir(c.nodo)));
    const suma = anchos.reduce((a, b) => a + b, 0) + SEP_X * Math.max(0, cols.length - 1);
    const w = Math.max(CAJA.w, suma);
    anchoDe.set(n, { w, cols, anchos, suma });
    return w;
  };
  arbol.forEach(medir);

  // 3) Las posiciones y las líneas
  const cajas = [];
  const lineas = [];
  let alto = 0;
  const yDe = (n) => fila.get(n) * filaAlto;
  const poner = (n, izq) => {
    const { w, cols, anchos, suma } = anchoDe.get(n);
    const y = yDe(n);
    let x0 = izq + (w - suma) / 2;
    const centros = [];
    cols.forEach((c, i) => {
      if (c.pila) {
        // Una columna con el lomo a la izquierda, o dos con el lomo al medio
        const dos = c.pila.length >= DOS_COLUMNAS;
        const lomo = dos ? x0 + CAJA.w + LOMO / 2 : x0 + LOMO / 2;
        const y1 = fila.get(c.pila[0]) * filaAlto;
        const porCol = dos ? Math.ceil(c.pila.length / 2) : c.pila.length;
        let hasta = y1;
        c.pila.forEach((h, k) => {
          const derecha = dos && k >= porCol;
          const xs = dos ? (derecha ? x0 + CAJA.w + LOMO : x0) : x0 + LOMO;
          const yk = y1 + (k % porCol) * (CAJA.h + SEP_PILA);
          cajas.push({ nodo: h, x: xs, y: yk });
          alto = Math.max(alto, yk + CAJA.h);
          hasta = Math.max(hasta, yk + CAJA.h / 2);
          // Rayita del lomo a la caja
          lineas.push(`M ${lomo} ${yk + CAJA.h / 2} H ${derecha || !dos ? xs : xs + CAJA.w}`);
        });
        centros.push({ x: lomo, hasta, medio: x0 + anchos[i] / 2 });
      } else {
        const cx = poner(c.nodo, x0);
        centros.push({ x: cx, hasta: yDe(c.nodo), medio: cx });
      }
      x0 += anchos[i] + SEP_X;
    });
    // El jefe va centrado sobre sus columnas, sin salirse de su lugar
    const medio = centros.length ? (centros[0].medio + centros[centros.length - 1].medio) / 2 : izq + w / 2;
    const cx = Math.min(Math.max(medio, izq + CAJA.w / 2), izq + w - CAJA.w / 2);
    cajas.push({ nodo: n, x: cx - CAJA.w / 2, y });
    alto = Math.max(alto, y + CAJA.h);
    if (centros.length) {
      const barra = y + CAJA.h + SEP_Y / 2;
      lineas.push(`M ${cx} ${y + CAJA.h} V ${barra}`);
      const xs = [cx, ...centros.map((c) => c.x)];
      if (Math.min(...xs) !== Math.max(...xs)) lineas.push(`M ${Math.min(...xs)} ${barra} H ${Math.max(...xs)}`);
      for (const c of centros) lineas.push(`M ${c.x} ${barra} V ${c.hasta}`);
    }
    return cx;
  };
  let x = 0;
  for (const n of arbol) {
    poner(n, x);
    x += anchoDe.get(n).w + SEP_X * 2;
  }
  return { ancho: Math.max(0, x - SEP_X * 2), alto, cajas, lineas };
}

/** Cuánto achicar el dibujo para que entre en un lugar (nunca agranda). */
export const escalaPara = (dibujo, ancho, alto) => Math.min(1, ancho / Math.max(1, dibujo.ancho), alto / Math.max(1, dibujo.alto));
