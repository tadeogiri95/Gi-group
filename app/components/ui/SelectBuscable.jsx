'use client';
// app/components/ui/SelectBuscable.jsx — un desplegable donde se puede
// escribir para filtrar (pedido de Tadeo del 11/11 para Finanzas).
//
// Se usa igual que un <select>: mismos value, onChange y <option>/<optgroup>
// adentro. Al tocarlo se abre la lista completa; lo que se escribe la filtra
// (sin importar mayúsculas ni tildes, cada palabra en cualquier orden). Con
// las flechas se recorre, Enter elige y Escape cierra. onChange recibe
// { target: { value } }, como el de un <select>, así no cambia nada más.
// K5 (28/11): al elegir con Enter el cursor pasa solo al casillero siguiente
// (como en una planilla); con el mouse se queda donde está. avanzar={false}
// lo apaga.
// Un <option data-detalle="…"> muestra debajo una explicación corta, que
// también se busca (13/11: "nafta" encuentra Combustibles).
import { Children, Fragment, isValidElement, useId, useMemo, useRef, useState } from 'react';

/** Texto plano de los hijos de un <option> ("{a} · {b}" → "a · b"). */
function textoDe(hijos) {
  if (hijos == null || typeof hijos === 'boolean') return '';
  if (typeof hijos === 'string' || typeof hijos === 'number') return String(hijos);
  if (Array.isArray(hijos)) return hijos.map(textoDe).join('');
  if (isValidElement(hijos)) return textoDe(hijos.props.children);
  return '';
}

/** Las opciones de los hijos: <option> sueltos o dentro de <optgroup>. */
export function opcionesDe(children) {
  const out = [];
  const recorrer = (nodos, grupo) => {
    Children.toArray(nodos).forEach((n) => {
      if (!isValidElement(n)) return;
      if (n.type === 'optgroup') { recorrer(n.props.children, n.props.label || null); return; }
      if (n.type === 'option') {
        const label = textoDe(n.props.children);
        const detalle = n.props['data-detalle'] ? String(n.props['data-detalle']) : '';
        out.push({ value: String(n.props.value ?? label), label, grupo, disabled: Boolean(n.props.disabled), ...(detalle ? { detalle } : {}) });
        return;
      }
      if (n.type === Fragment) recorrer(n.props.children, grupo);
    });
  };
  recorrer(children, null);
  return out;
}

/** Minúsculas y sin tildes, para comparar. */
export const normalizar = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Las opciones que coinciden con lo escrito: cada palabra tiene que estar (en el texto o en el grupo). */
export function filtrarOpciones(opciones, texto) {
  const palabras = normalizar(texto).split(/\s+/).filter(Boolean);
  if (!palabras.length) return opciones;
  return opciones.filter((o) => {
    const donde = normalizar(`${o.label} ${o.grupo || ''} ${o.detalle || ''}`);
    return palabras.every((p) => donde.includes(p));
  });
}

/** Casilleros donde se escribe o se elige (no botones: Enter ahí no guarda nada por error). */
const CAMPOS = 'input:not([type=hidden]):not([type=button]):not([type=submit]):not([disabled]), select:not([disabled]), textarea:not([disabled])';

/**
 * El casillero que sigue a `el`, dentro del mismo formulario o ventana
 * (o de la página si no hay ninguno). null si es el último.
 */
export function campoSiguiente(el) {
  if (!el || typeof document === 'undefined') return null;
  const caja = el.closest?.('form, [role="dialog"], dialog') || document;
  const todos = Array.from(caja.querySelectorAll(CAMPOS)).filter((c) => c.tabIndex >= 0 && !c.closest('[hidden], [aria-hidden="true"]') && !c.readOnly);
  const i = todos.indexOf(el);
  return i >= 0 ? todos[i + 1] || null : null;
}

/** Pasa el cursor al casillero siguiente cuando ya se dibujó lo que cambió. */
export function pasarAlSiguiente(el) {
  if (!el) return;
  setTimeout(() => {
    const prox = campoSiguiente(el);
    if (!prox) return;
    prox.focus();
    try { if (prox.tagName === 'INPUT' && prox.type !== 'checkbox' && prox.type !== 'radio') prox.select?.(); } catch { /* nada */ }
  }, 0);
}

/** El renglón "➕ Nuevo…" del final (prop nuevo). */
const NUEVO = '__nuevo__';

/**
 * nuevo (opcional, 11/11): { etiqueta, onElegir(texto) } agrega al final de la
 * lista un renglón "➕ etiqueta: «lo escrito»" para dar de alta lo que no está
 * (un proveedor o un cliente nuevo) sin cambiar de pantalla.
 *
 * listaAncha (opcional, 12/11): la lista se abre más ancha que el casillero
 * (hasta 34rem, sin pasarse de la pantalla) y cada opción se lee entera, para
 * nombres largos como las cuentas ("01.01.01.003.002 · BANCO CREDICOOP…").
 */
export default function SelectBuscable({
  value, onChange, children, className = 'g-input w-full', disabled = false, id, placeholder,
  'aria-label': ariaLabel, nuevo, listaAncha = false, avanzar = true, ...rest
}) {
  // El ancho (w-*, min-w-*, max-w-*, flex-1…) va a la caja de afuera; el
  // casillero de adentro siempre ocupa todo
  const clases = String(className).split(/\s+/).filter(Boolean);
  const esAncho = (c) => /^(w-|min-w-|max-w-|flex-|basis-|grow|shrink|self-)/.test(c);
  const afuera = clases.filter(esAncho);
  const contenedor = `relative ${afuera.length ? afuera.join(' ') : 'w-full'}`;
  const claseInput = [...clases.filter((c) => !esAncho(c)), 'w-full', 'g-buscable'].join(' ');
  const propio = useId();
  const idInput = id || propio;
  const idLista = `${idInput}-lista`;
  const opciones = useMemo(() => opcionesDe(children), [children]);
  const elegida = opciones.find((o) => o.value === String(value ?? ''));
  const vacia = opciones.find((o) => o.value === '');
  const [abierta, setAbierta] = useState(false);
  const [texto, setTexto] = useState('');
  const [activa, setActiva] = useState(0);
  const lista = useRef(null);
  const campo = useRef(null);

  const encontradas = useMemo(() => filtrarOpciones(opciones, texto), [opciones, texto]);
  const escrito = texto.trim();
  const visibles = nuevo
    ? [...encontradas, { value: NUEVO, label: `➕ ${nuevo.etiqueta}${escrito ? `: «${escrito}»` : ''}`, grupo: null, disabled: false }]
    : encontradas;

  const elegir = (o) => {
    if (!o || o.disabled) return;
    setAbierta(false);
    setTexto('');
    if (o.value === NUEVO) { nuevo?.onElegir?.(escrito); return; }
    if (o.value !== String(value ?? '')) onChange?.({ target: { value: o.value } });
  };

  const abrir = () => {
    if (disabled) return;
    setTexto('');
    setActiva(Math.max(0, opciones.findIndex((o) => o.value === String(value ?? ''))));
    setAbierta(true);
  };

  const mover = (paso) => {
    if (!abierta) { abrir(); return; }
    const n = visibles.length;
    if (!n) return;
    const i = (activa + paso + n) % n;
    setActiva(i);
    lista.current?.querySelector?.(`[data-i="${i}"]`)?.scrollIntoView?.({ block: 'nearest' });
  };

  const teclas = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); mover(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); mover(-1); }
    else if (e.key === 'Enter') {
      if (!abierta) return;
      e.preventDefault();
      const o = visibles[activa];
      elegir(o);
      // K5: elegido con Enter, el cursor sigue al próximo casillero ("➕ Nuevo" abre su ventana)
      if (avanzar && o && !o.disabled && o.value !== NUEVO) pasarAlSiguiente(campo.current);
    }
    else if (e.key === 'Escape') { if (abierta) { e.preventDefault(); e.stopPropagation(); setAbierta(false); setTexto(''); } }
  };

  const escribir = (e) => {
    const t = e.target.value;
    // Si lo escrito es justo el valor o el texto de una opción, queda elegida
    const exacta = opciones.find((o) => !o.disabled && (o.value === t || normalizar(o.label) === normalizar(t)) && t !== '');
    if (exacta) { elegir(exacta); return; }
    setTexto(t);
    setActiva(0);
    setAbierta(true);
  };

  const mostrado = abierta ? texto : (elegida && elegida.value !== '' ? elegida.label : '');
  const sugerencia = abierta && elegida?.label ? elegida.label : (placeholder || vacia?.label || 'Escribí para buscar…');

  return (
    <div className={contenedor}>
      <input
        {...rest}
        ref={campo}
        id={idInput}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={abierta}
        aria-controls={idLista}
        aria-autocomplete="list"
        autoComplete="off"
        className={claseInput}
        disabled={disabled}
        value={mostrado}
        placeholder={sugerencia}
        onFocus={abrir}
        onClick={() => { if (!abierta) abrir(); }}
        onChange={escribir}
        onKeyDown={teclas}
        onBlur={() => { setAbierta(false); setTexto(''); }}
      />
      {abierta && (
        <ul
          ref={lista}
          id={idLista}
          role="listbox"
          aria-label={ariaLabel ? `Opciones de ${ariaLabel}` : 'Opciones'}
          className={`absolute z-50 left-0 mt-1 overflow-y-auto rounded-lg border border-gypi-border bg-gypi-bg shadow-lg py-1 m-0 list-none ${listaAncha ? 'min-w-full w-max max-w-[min(34rem,calc(100vw-2rem))] max-h-80' : 'right-0 max-h-64'}`}
        >
          {encontradas.length === 0 && <li className="px-3 py-2 text-[13px] text-gypi-dim">No hay coincidencias</li>}
          {visibles.map((o, i) => {
            const titulo = o.grupo && (i === 0 || visibles[i - 1].grupo !== o.grupo);
            const marcada = o.value === String(value ?? '');
            return (
              <Fragment key={`${o.grupo || ''}|${o.value}`}>
                {titulo && <li role="presentation" className="px-3 pt-2 pb-1 text-[12px] font-semibold uppercase tracking-wide text-gypi-dim">{o.grupo}</li>}
                <li role="option" data-i={i} aria-selected={marcada} aria-disabled={o.disabled || undefined}
                  onMouseDown={(e) => { e.preventDefault(); elegir(o); }}
                  onMouseEnter={() => setActiva(i)}
                  className={`px-3 py-2 min-h-[40px] text-[14px] text-gypi-text cursor-pointer ${listaAncha ? 'whitespace-normal break-words leading-snug' : ''} ${i === activa ? 'bg-gypi-surface' : ''} ${o.disabled ? 'opacity-50' : ''} ${marcada ? 'font-semibold' : ''}`}>
                  {o.detalle ? (
                    <span className="flex flex-col">
                      <span>{o.label}</span>
                      <span className="text-[12px] font-normal leading-snug text-gypi-dim whitespace-normal">{o.detalle}</span>
                    </span>
                  ) : o.label}
                </li>
              </Fragment>
            );
          })}
        </ul>
      )}
    </div>
  );
}
