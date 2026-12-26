"use client";
// /{slug}/puesto — Celular fijo de un puesto (U9, 25/12). Ver components/screens/PuestoScreen.jsx.
import { useParams } from "next/navigation";
import PuestoScreen from "../../components/screens/PuestoScreen";

export default function PuestoPage() {
  const { slug } = useParams();
  return <PuestoScreen slug={slug} />;
}
