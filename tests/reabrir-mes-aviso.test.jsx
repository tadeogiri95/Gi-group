// tests/reabrir-mes-aviso.test.jsx — F3 de "corregir cualquier registro"
// (06/12): lo que choca con un mes cerrado ofrece reabrirlo ahí mismo.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { EVENTO_MES_CERRADO, revisarMesCerrado, avisarMesCerrado } from "../app/lib/avisoMesCerrado.js";
import { apiFetch } from "../app/lib/supabase.js";
import { textoMesCerrado } from "../app/lib/finanzasMeses.js";

const { default: ReabrirMesAviso } = await import("../app/components/ReabrirMesAviso.jsx");

afterEach(() => cleanup());

function escuchar() {
  const meses = [];
  const f = (e) => meses.push(e.detail.mes);
  window.addEventListener(EVENTO_MES_CERRADO, f);
  return { meses, fin: () => window.removeEventListener(EVENTO_MES_CERRADO, f) };
}
const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const esperar = () => new Promise((r) => setTimeout(r, 10));

test("aviso — solo un 409 por mes cerrado avisa, y la respuesta se sigue pudiendo leer", async () => {
  const { meses, fin } = escuchar();
  const res = json({ error: textoMesCerrado("2026-10"), mes_cerrado: "2026-10" }, 409);
  revisarMesCerrado(res);
  revisarMesCerrado(json({ error: "La orden cambió mientras tanto" }, 409));
  revisarMesCerrado(json({ mes_cerrado: "2026-10" }, 200));
  avisarMesCerrado("cualquiera");
  await esperar();
  assert.deepEqual(meses, ["2026-10"]);
  assert.match((await res.json()).error, /Octubre de 2026 está cerrado/);
  fin();
});

test("apiFetch — avisa cuando lo que se guarda choca con un mes cerrado", async () => {
  const { meses, fin } = escuchar();
  global.fetch = async () => json({ error: "cerrado", mes_cerrado: "2026-09" }, 409);
  const res = await apiFetch("/api/finanzas/operaciones", { method: "POST", body: "{}" });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).mes_cerrado, "2026-09");
  await esperar();
  assert.deepEqual(meses, ["2026-09"]);
  fin();
});

test("pantalla — pide el motivo y reabre el mes", async () => {
  const posts = [];
  global.fetch = async (url, o = {}) => { posts.push({ url: String(url), body: JSON.parse(o.body) }); return json({ ok: true }, 200); };
  let cerrado = null;
  render(<ReabrirMesAviso mes="2026-10" onCerrar={(v) => { cerrado = v; }} />);
  assert.ok(screen.getByText("🔒 Octubre de 2026 está cerrado"));
  const boton = screen.getByRole("button", { name: "🔓 Reabrir octubre de 2026" });
  fireEvent.click(boton);
  assert.ok(await screen.findByText(/Escribí el motivo/));
  assert.equal(posts.length, 0);
  fireEvent.change(screen.getByLabelText("Motivo para reabrir el mes"), { target: { value: "Corregir una compra" } });
  fireEvent.click(boton);
  await waitFor(() => assert.equal(cerrado, true));
  assert.match(posts[0].url, /\/api\/finanzas\/meses$/);
  assert.deepEqual(posts[0].body, { accion: "reabrir", mes: "2026-10", motivo: "Corregir una compra" });

  cleanup();
  render(<ReabrirMesAviso mes="2026-10" onCerrar={(v) => { cerrado = v; }} />);
  fireEvent.click(screen.getByRole("button", { name: "Dejarlo cerrado" }));
  assert.equal(cerrado, false);
});

test("inicio — escucha el aviso y abre la pregunta solo para el Dueño", () => {
  const src = readFileSync(new URL("../app/[slug]/HomeContent.jsx", import.meta.url), "utf8");
  assert.match(src, /addEventListener\(EVENTO_MES_CERRADO/);
  assert.match(src, /conReabrir = !!u && u\.rol === "gerencial" && !isDemo/);
  assert.match(src, /conReabrir && mesCerrado && <ReabrirMesAviso/);
});
