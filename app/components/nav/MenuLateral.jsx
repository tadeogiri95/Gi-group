'use client';
// MenuLateral — Menú a la izquierda en la computadora (auditoría 01/11, PR 5).
// Solo para la oficina (gerencia y administración) y solo desde 1024 px: en
// el celular y en tablets sigue la barra de abajo. Tiene lo mismo que la
// barra, pero abierto: Inicio, cada botón (Presupuestos, Producción,
// Materiales, Logística, Finanzas) con sus opciones a la vista, Equipo,
// Permisos, Mantenimiento y Más.
// Las opciones que la empresa no contrató se ven con 🔒, como en las pestañas.
import { tieneModulo } from '../../lib/modulos';
import { BOTONES_GESTION, ICONO_GESTION, conBoton, opcionesBoton, renglonDe } from '../../lib/menuGestion';
import { GRUPOS_FINANZAS } from '../../lib/finanzasInicio';
import { claseModulo, identidadModulo } from '../../lib/identidadModulos';
import ModoEsencial from '../ModoEsencial';

const ICONO = ICONO_GESTION;
// Finanzas (171) solo aparece para el Dueño
// N1 (auditoría 12/12): en el orden de la cadena de valor. Mantenimiento es
// un apoyo: va más abajo, después de Personal (en el celular, dentro de Más).
const BOTONES = ['presupuestos', 'proyectos', 'inventario', 'logistica', 'finanzas'];
const BOTONES_APOYO = ['mantenimiento'];

/** La opción que está abierta en un botón: la elegida o la primera que la empresa tiene. */
export function opcionAbierta(boton, empresa, usuario, seccion) {
  const ops = opcionesBoton(boton, empresa, usuario);
  if (ops.some((o) => o.id === seccion)) return seccion;
  return (ops.find((o) => tieneModulo(empresa, o.modulo)) || ops[0])?.id || null;
}

// Finanzas en grupos (auditoría 12/11, parte 13): fuera de Finanzas el menú
// muestra un solo renglón (su Inicio, que tiene todo por tema); adentro se
// abre con los temas de finanzasInicio.js como subtítulos. Antes eran 14
// renglones y en la computadora lo último quedaba fuera de la pantalla.
const TEMA_FINANZAS = new Map(GRUPOS_FINANZAS.flatMap((g) => g.opciones.map((id) => [id, g.titulo])));

/** Junta en un renglón las pantallas de RENGLONES_JUNTOS. Abre la primera
 *  de sus pantallas y queda marcado con cualquiera de ellas. */
function juntarRenglones(items, boton = 'finanzas') {
  const vistos = new Set();
  const out = [];
  for (const it of items) {
    const r = renglonDe(it.opcion);
    if (!r) { out.push(it); continue; }
    if (vistos.has(r.id)) continue;
    vistos.add(r.id);
    const hijos = r.hijos.filter((id) => items.some((x) => x.opcion === id));
    const primera = items.find((x) => x.opcion === hijos[0]);
    out.push({
      ...primera, id: `${boton}:${r.id}`, label: r.label, icono: r.icono, hijos,
      bloqueado: hijos.every((id) => items.find((x) => x.opcion === id)?.bloqueado),
    });
  }
  return out;
}

/** Grupos y renglones del menú para esta empresa y este usuario.
 *  abierto: la pantalla que se está mirando (Finanzas se despliega solo ahí). */
export function gruposMenu(empresa, usuario, pend = 0, abierto = null) {
  const grupos = [{ id: 'inicio', items: [{ id: 'home', destino: 'home', pantalla: 'home', label: 'Inicio', icono: '🏠' }] }];
  const agregarBoton = (b) => {
    if (!conBoton(b, empresa, usuario)) return;
    let items = opcionesBoton(b, empresa, usuario).filter((o) => o.enMenu !== false).map((o) => ({
      id: `${b}:${o.id}`, destino: `${b}:${o.id}`, pantalla: b, opcion: o.id,
      label: o.label, icono: ICONO[o.id] || '•', bloqueado: !tieneModulo(empresa, o.modulo),
      ...(b === 'finanzas' && TEMA_FINANZAS.has(o.id) ? { tema: TEMA_FINANZAS.get(o.id) } : {}),
    }));
    // N1 (28/11): Informes, Cierre de mes y Libro y S.O.S van en un renglón
    // cada uno (las pantallas de adentro son pestañas): 12 renglones, no 20
    // C1 (auditoría 04/12): también Materiales → 🧺 Por acomodar
    items = juntarRenglones(items, b);
    if (b === 'finanzas' && abierto !== 'finanzas') {
      items = items.filter((it) => !it.tema).map((it) => (it.opcion === 'fin-inicio' ? { ...it, label: 'Inicio y todo Finanzas' } : it));
    }
    grupos.push({ id: b, titulo: BOTONES_GESTION[b].label, items });
  };
  BOTONES.forEach(agregarBoton);
  // Personal con lugar propio (auditoría 12/11, parte 13): antes iba mezclado con Más
  grupos.push({
    id: 'personal',
    titulo: 'Personal',
    items: [
      { id: 'equipo', destino: 'equipo', pantalla: 'equipo', label: 'Equipo y horarios', icono: '👥' },
      { id: 'solicitudes', destino: 'solicitudes', pantalla: 'solicitudes', label: 'Permisos', icono: '📨', badge: pend },
    ],
  });
  BOTONES_APOYO.forEach(agregarBoton);
  grupos.push({
    id: 'empresa',
    titulo: 'Empresa',
    items: [{ id: 'config', destino: 'config', pantalla: 'config', label: 'Más', icono: '☰' }],
  });
  return grupos;
}

export default function MenuLateral({ empresa, usuario, pend = 0, screen, seccion, onIr, onBuscar }) {
  const grupos = gruposMenu(empresa, usuario, pend, screen);
  const activo = (it) => {
    if (!it.opcion) return screen === it.pantalla;
    if (screen !== it.pantalla) return false;
    const abierta = opcionAbierta(it.pantalla, empresa, usuario, seccion);
    return it.hijos ? it.hijos.includes(abierta) : abierta === it.opcion;
  };
  return (
    <aside aria-label="Menú" className="menu-lateral shrink-0 w-[232px] h-full overflow-y-auto border-r border-gypi-border bg-gypi-bg px-3 py-4 font-body">
      <div className="flex items-center gap-2 px-2 mb-4 min-h-[40px]">
        {empresa?.logo_url
          ? <img src={empresa.logo_url} alt="" className="w-8 h-8 rounded-lg object-contain shrink-0" />
          : <span aria-hidden="true" className="w-8 h-8 rounded-lg bg-gypi-amber shrink-0" />}
        <span className="font-heading text-[16px] font-bold text-gypi-text leading-tight line-clamp-2">{empresa?.nombre || 'Gypi'}</span>
      </div>
      {/* Buscador general (auditoría 04/12, C2): también con Ctrl+K */}
      {onBuscar && (
        <button type="button" onClick={onBuscar} aria-label="Buscar en Gypi (Ctrl+K)"
          className="w-full min-h-[44px] mb-3 flex items-center gap-2 px-2.5 rounded-lg border border-gypi-border bg-gypi-surface cursor-pointer text-left text-[13px] text-gypi-dim">
          <span aria-hidden="true">🔍</span>
          <span className="flex-1">Buscar…</span>
          <kbd className="text-[12px] font-mono text-gypi-dim">Ctrl K</kbd>
        </button>
      )}
      <nav aria-label="Navegación principal en la computadora">
        {/* D1 (manual de gerencia): cada módulo con su color (rayita en el título y fondo de lo elegido) */}
        {grupos.map((g) => (
          <div key={g.id} className={`mb-3 ${claseModulo(g.id)}`}>
            {g.titulo && <div className={`g-overline text-gypi-dim px-2 mb-1${identidadModulo(g.id) ? ' mod-barra' : ''}`}>{g.titulo}</div>}
            {g.items.map((it, i) => {
              const on = activo(it);
              const tema = it.tema && it.tema !== g.items[i - 1]?.tema && it.tema !== it.label ? it.tema : null;
              return (
                <div key={it.id}>
                {tema && <div className="text-xs font-bold text-gypi-dim px-2 pt-2 pb-0.5 pl-9">{tema}</div>}
                <button type="button" onClick={() => onIr(it.destino)} aria-current={on ? 'page' : undefined}
                  className={`w-full min-h-[44px] flex items-center gap-2 px-2 rounded-lg border-none cursor-pointer text-left text-[14px] ${on ? `${identidadModulo(g.id) ? 'mod-activo' : 'bg-gypi-amber/15'} text-gypi-text font-bold` : 'bg-transparent text-gypi-dim font-medium hover:bg-gypi-surface'}`}>
                  <span aria-hidden="true" className="w-5 text-center">{it.icono}</span>
                  <span className="flex-1 min-w-0 truncate">{it.label}</span>
                  {it.bloqueado && <span aria-label="No contratado">🔒</span>}
                  {it.badge > 0 && <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-gypi-red text-white text-xs font-extrabold font-mono flex items-center justify-center">{it.badge > 99 ? '99+' : it.badge}</span>}
                </button>
                </div>
              );
            })}
          </div>
        ))}
      </nav>
      {/* Modo "Lo esencial" (29/12): "Ver todo" a mano, al pie del menú */}
      <ModoEsencial compacto />
    </aside>
  );
}
