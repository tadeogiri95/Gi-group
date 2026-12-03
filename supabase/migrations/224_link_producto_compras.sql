-- 224: link del producto en los pedidos de material y en la orden de compra
--
-- CONTEXTO (03/12): Tadeo pidió poder pegar un link en Materiales → Compras.
-- Eligió "link del producto en cada pedido": al pedir material se pega el
-- link de la página del producto (MercadoLibre, la web del proveedor…). Se
-- ve con 🔗 en la lista de pedidos y en A comprar, pasa al renglón de la
-- orden de compra al armarla y sale en el PDF y en el WhatsApp/email.
--
-- Esta migración:
--   1. pedidos_compra.link (hasta 500 letras, solo http:// o https://).
--   2. ordenes_compra_items.link (lo mismo; se copia del pedido al armar la OC).
--
-- Sin la migración todo sigue andando sin link: si alguien pega uno, la
-- app avisa que falta correr la 224.
--
-- ORDEN: se puede correr antes o después de unir el PR. Es idempotente. Va
-- en un solo bloque (do $mig$ ... $mig$) por el editor SQL de Supabase.

do $mig$
begin
  alter table public.pedidos_compra add column if not exists link text;
  alter table public.pedidos_compra drop constraint if exists pedidos_compra_link_check;
  alter table public.pedidos_compra add constraint pedidos_compra_link_check
    check (link is null or (char_length(link) <= 500 and link ~* '^https?://'));

  alter table public.ordenes_compra_items add column if not exists link text;
  alter table public.ordenes_compra_items drop constraint if exists ordenes_compra_items_link_check;
  alter table public.ordenes_compra_items add constraint ordenes_compra_items_link_check
    check (link is null or (char_length(link) <= 500 and link ~* '^https?://'));
end
$mig$;

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select column_name, table_name from information_schema.columns
--    where column_name = 'link' and table_name in ('pedidos_compra', 'ordenes_compra_items');
--   -- 2 filas
