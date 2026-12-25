'use client';
// app/hooks/useApagado.js — ¿La empresa apagó este módulo o esta parte de un
// módulo en Más → Módulos? Para las pantallas que no reciben `empresa`.
// Sin sesión alrededor (tests, demo) no hay nada apagado.
import { useContext } from "react";
import { AuthContext } from "../context/AuthContext";
import { moduloApagado } from "../lib/modulos";

export function useApagado(id) {
  return moduloApagado(useContext(AuthContext)?.empresa, id);
}
