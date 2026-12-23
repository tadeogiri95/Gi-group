// app/lib/conteoStockAviso.js — Aviso al celular de gerencia cuando pasa una
// semana sin contar stock (auditoría 22/12, U3). Lo corre el cron diario de
// las 7 (api/cron/flota-alertas), solo los lunes. Las empresas que no
// retiraron nada en 90 días no usan el stock: no se les avisa.
import { sbGet } from "./sbHelpers";
import { enviarPushGerencia } from "./pushGerencia";
import { avisoSinContar, DIAS_MAS_USADOS } from "./conteoStock";

const esLunes = (hoy) => new Date(`${hoy}T12:00:00Z`).getUTCDay() === 1;

/** Devuelve { avisado, push } o null si hoy no toca. messaging: para pruebas. */
export async function avisarSinConteo(empresa, hoy, { messaging } = {}) {
  if (!esLunes(hoy)) return null;
  const e = empresa.id;
  const desde = new Date(new Date(`${hoy}T12:00:00Z`).getTime() - DIAS_MAS_USADOS * 86400000).toISOString().slice(0, 10);
  const [usa, ultimo] = await Promise.all([
    sbGet(`movimientos_stock?empresa_id=eq.${e}&tipo=eq.consumo&anulado=eq.false&fecha=gte.${desde}&select=id&limit=1`),
    sbGet(`conteos_stock?empresa_id=eq.${e}&select=fecha&order=fecha.desc,id.desc&limit=1`),
  ]);
  const aviso = usa?.length ? avisoSinContar(ultimo?.[0]?.fecha || null, hoy) : null;
  if (!aviso) return { avisado: false, push: 0 };
  const push = await enviarPushGerencia(e, { ...aviso, data: { tipo: "conteo_stock", url: `/${empresa.slug}` } }, { messaging });
  return { avisado: true, push };
}
