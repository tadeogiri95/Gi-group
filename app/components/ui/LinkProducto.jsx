// app/components/ui/LinkProducto.jsx — el link del producto de un pedido o
// de un renglón de la orden de compra (224). Abre en otra pestaña y muestra
// solo el sitio (mercadolibre.com.ar), no el link entero.

import { hrefSeguro, sitioDeLink } from "../../lib/compras";

export default function LinkProducto({ link, className = "" }) {
  const href = hrefSeguro(link);
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={href}
      className={`inline-flex items-center min-h-[44px] text-[12px] font-semibold text-gypi-amber-ink underline break-all ${className}`}>
      🔗 Ver producto en {sitioDeLink(href)}
    </a>
  );
}
