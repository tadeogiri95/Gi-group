"use client";
// app/components/IrAlPuesto.jsx — Si este celular está fijo en un puesto (U9),
// al abrir Gypi va directo a escanear en vez de pedir usuario y clave.
import { useEffect } from "react";
import { slugDelPuesto } from "../lib/puestoCliente";

export default function IrAlPuesto() {
  useEffect(() => {
    const slug = slugDelPuesto();
    if (slug) window.location.replace(`/${slug}/puesto`);
  }, []);
  return null;
}
