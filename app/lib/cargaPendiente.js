// app/lib/cargaPendiente.js — El tipo pedido desde 📥 Cargar ingreso / 📤
// Cargar consumo en Stock o Inventario, para que Movimientos abra el
// formulario directo (17/11). Queda acá (y no en el estado de la pantalla)
// porque al cambiar de pestaña cambia la dirección y la pantalla se arma de
// nuevo. Se usa una sola vez. Está aparte de MovimientosScreen para que pedirlo
// no obligue a bajar esa pantalla (G1, auditoría 04/12).
let tipoPendiente = null;

export function pedirCarga(tipo) { tipoPendiente = tipo; }
export function cargaPendiente() { return tipoPendiente; }
export function olvidarCarga() { tipoPendiente = null; }
