// app/lib/sentryPrivacidad.js — S6 (auditoría 12/12): qué datos manda Gypi a
// Sentry. La versión 11 de Sentry junta por defecto mucho más que la 10
// (cookies, cuerpos de pedidos, datos de consultas a la base, entradas y
// salidas de IA, variables). Gypi maneja datos de empleados y de plata: se
// deja todo apagado, igual que en la 10, y solo viaja el error con su pila.

/** @type {import("@sentry/core").DataCollection} */
export const DATOS_SENTRY = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
};

/** Opciones comunes a celular/PC, servidor y edge. */
export const OPCIONES_SENTRY = {
  dataCollection: DATOS_SENTRY,
  // En la 11 los avisos (captureMessage) traen una pila inventada que arma
  // grupos nuevos: se mantiene como en la 10.
  attachStacktrace: false,
};
