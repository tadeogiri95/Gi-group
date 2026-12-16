'use client';
// app/hooks/useUnidadesCompra.js — Las unidades de compra que guardó la
// oficina (parte 8 del plan de inventario; migración 244), leídas una vez por
// página. Devuelve { guardadas: Map, equivalencia(a), recargar }.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { equivalenciaDe, mapaUnidades } from "../lib/unidadesCompra";

let enMemoria = null;
let pidiendo = null;

/** Lee /api/stock/unidades (una sola vez por página, salvo forzar). */
export async function pedirUnidadesCompra(forzar = false) {
  if (enMemoria && !forzar) return enMemoria;
  if (pidiendo && !forzar) return pidiendo;
  pidiendo = apiFetch("/api/stock/unidades")
    .then((r) => (r.ok ? r.json() : { unidades: [] }))
    .catch(() => ({ unidades: [] }))
    .then((d) => {
      enMemoria = { guardadas: mapaUnidades(d.unidades), faltaMigracion: !!d.falta_migracion };
      pidiendo = null;
      return enMemoria;
    });
  return pidiendo;
}

/** Para los tests: olvida lo leído. */
export function olvidarUnidadesCompra() {
  enMemoria = null;
  pidiendo = null;
}

export function useUnidadesCompra(activo = true) {
  const [datos, setDatos] = useState(enMemoria || { guardadas: new Map(), faltaMigracion: false });
  useEffect(() => {
    if (!activo) return undefined;
    let vivo = true;
    pedirUnidadesCompra().then((d) => { if (vivo) setDatos(d); });
    return () => { vivo = false; };
  }, [activo]);
  const recargar = useCallback(async () => setDatos(await pedirUnidadesCompra(true)), []);
  const equivalencia = useCallback((a) => equivalenciaDe(a, datos.guardadas), [datos]);
  return { ...datos, equivalencia, recargar };
}
