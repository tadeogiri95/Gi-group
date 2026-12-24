/** @type {import('next').NextConfig} */
// Sentry 11: withSentryConfig se importa desde "@sentry/nextjs/config"
import { withSentryConfig } from "@sentry/nextjs/config";

// Los security headers (CSP, HSTS, X-Frame-Options, etc.) viven en proxy.ts
// — es el middleware activo en Next.js 16 y siempre gana sobre headers()
// para las claves que se solapan. Mantener ambos generaba dos fuentes de
// verdad divergentes (ver comentario en proxy.ts).

const nextConfig = {
  reactStrictMode: true,
  // El indicador de desarrollo abajo a la izquierda tapaba "Más" del menú lateral (e2e)
  devIndicators: { position: "bottom-right" },

  images: {
    remotePatterns: [
      { protocol: "https", hostname: "*.supabase.co" },
      { protocol: "https", hostname: "*.supabase.in" },
    ],
  },
};

export default withSentryConfig(nextConfig, {
  // Sube source maps a Sentry en cada deploy para stack traces legibles
  silent: !process.env.CI,
  widenClientFileUpload: true,
  // Oculta los source maps del bundle público (Sentry 11 cambió la opción vieja
  // por sourcemaps.delete). Se borran aunque no haya subida a Sentry.
  sourcemaps: { delete: true },
  // Tunneling evita que bloqueadores de anuncios corten los eventos
  tunnelRoute: "/monitoring",
});
