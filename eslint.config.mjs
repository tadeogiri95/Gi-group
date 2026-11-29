import nextConfig from "eslint-config-next";
import unusedImports from "eslint-plugin-unused-imports";
import security from "eslint-plugin-security";

// Reusa las instancias de plugins ya registradas por eslint-config-next
// (next, react-hooks, import, etc.) para poder bajar la severidad de sus
// reglas más abajo sin "no se encontró el plugin X".
const nextPlugins = Object.assign({}, ...nextConfig.map((c) => c.plugins || {}));

const config = [
  { ignores: [".next/**", "node_modules/**", "test-results/**", "playwright-report/**"] },
  ...nextConfig,
  {
    plugins: { ...nextPlugins, "unused-imports": unusedImports, security },
    rules: {
      ...security.configs.recommended.rules,

      // C1 (auditoría 28/11): apagadas las que solo daban falsas alarmas,
      // para que un aviso nuevo se vea (había 1.914 y tapaban los reales).
      // - object-injection (1.178): marca todo obj[clave]; acá las claves
      //   salen del propio código o de ids ya validados, no del usuario.
      // - unsafe-regex (52): mira la forma de la expresión, no si de verdad
      //   puede trabarse. Las 52 se revisaron el 29/11: todas recorren el
      //   texto una sola vez, y lo que llega del usuario tiene largo máximo.
      "security/detect-object-injection": "off",
      "security/detect-unsafe-regex": "off",
      "security/detect-non-literal-fs-filename": "warn",
      // Detecta imports muertos — el problema concreto de la Etapa 1
      // (contexts/helpers importados y nunca usados) y de la Etapa 10
      // (~230 líneas de dead code que costó encontrar a mano).
      "unused-imports/no-unused-imports": "warn",

      // Bloquea imports que ya causaron bugs reales en este proyecto.
      "no-restricted-imports": ["error", {
        paths: [
          {
            name: "next/router",
            message: "Este proyecto usa App Router — importá de next/navigation, no de next/router (Pages Router).",
          },
        ],
      }],

      // Reglas del React Compiler (eslint-config-next las trae). Gypi no usa
      // el compilador: estas solo sugieren cómo escribir para él, no marcan
      // errores (C1, 29/11). Las que sí marcan algo real quedan en warn y
      // npm run lint no deja pasar ningún aviso (--max-warnings 0).
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/preserve-manual-memoization": "off",
      "react-hooks/purity": "off",
      "react-hooks/static-components": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/immutability": "warn",
      // Comillas y apóstrofes en el texto: React los muestra bien.
      "react/no-unescaped-entities": "off",
      // Las fotos son de los usuarios (Supabase, fotos recién sacadas): <img> a propósito.
      "@next/next/no-img-element": "off",
      // Ir a /api/auth/google o recargar la app entera es a propósito con window.location.
      "@next/next/no-location-assign-relative-destination": "off",
      "@next/next/no-html-link-for-pages": "warn",
      // Las fuentes se cargan una vez en app/layout.js, a propósito.
      "@next/next/no-page-custom-font": "off",
      "import/no-anonymous-default-export": "warn",
    },
  },
  // Las pruebas leen sus propios archivos y arman expresiones para buscar en el código
  {
    files: ["tests/**", "e2e/**"],
    rules: {
      "security/detect-non-literal-fs-filename": "off",
      "security/detect-non-literal-regexp": "off",
    },
  },
];

export default config;
