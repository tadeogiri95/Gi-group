-- 235: 🧮 Presupuestero — el cliente sale de la agenda (pedido de Tadeo, 10/12)
--
-- CONTEXTO: hasta ahora el cliente del presupuesto era un texto escrito a
-- mano. Ahora se elige de la agenda de clientes (Finanzas → Personas) o se
-- da de alta ahí mismo con sus datos (CUIT, teléfono, email, dirección).
--
-- Esta migración suma presupuestos.cliente_id: el cliente de la agenda
-- (fin_clientes). El nombre sigue guardado en `cliente` (texto) para que los
-- presupuestos viejos y los PDF no cambien. Si el cliente se borra, el
-- presupuesto queda con el nombre y sin el enlace.
--
-- ORDEN: correrla ANTES o DESPUÉS de unir el PR: sin ella Gypi guarda el
-- nombre igual y avisa que falta. Es idempotente, un solo bloque.

do $mig$
begin
  alter table public.presupuestos add column if not exists cliente_id bigint references public.fin_clientes(id) on delete set null;
  create index if not exists presupuestos_cliente on public.presupuestos (empresa_id, cliente_id) where cliente_id is not null;
  notify pgrst, 'reload schema';
end
$mig$;
