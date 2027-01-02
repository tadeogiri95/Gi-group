'use client';
// app/components/ModalUbicacion.jsx — La ventana para crear o editar una
// ubicación de fichaje (mapa, dirección, link de Maps o Plus Code y radio).
// Salió de geolocalizacion_screen.jsx (auditoría 01/01/2027, cambio 9: estaba
// en 956 líneas con el tope en 1000). Es el mismo código, sin cambios.
import { useState } from "react";
import dynamic from "next/dynamic";
import { Button } from "./ui";
import { useEscape } from "../hooks/useEscape";
// Link de Maps, coordenadas y Plus Code: en app/lib/ubicacion.js (Logística los usa también)
import { parseMapsInput, decodePlusCode } from "../lib/ubicacion";

/* ═══ LEAFLET MAP (dynamic import — SSR-safe) ═══ */
const LeafletMap = dynamic(() => import("./LeafletMap"), { ssr: false, loading: () => <div className="h-[260px] flex items-center justify-center bg-gypi-surf-hi rounded-xl text-gypi-dim text-[13px]">Cargando mapa...</div> });

/* ═══ GEOCODING via server-side proxy ═══ */
async function geocodeAddress(query) {
  const res = await fetch(`/api/geocode?q=${encodeURIComponent(query)}`);
  if (!res.ok) return [];
  const data = await res.json();
  if (data.error) return [];
  return data;
}

/* ═══ MODAL UBICACIÓN ═══ */
export default function ModalUbicacion({ ubicacion, onClose, onSave, saving, plantas = [] }) {
  useEscape(onClose);
  const isEdit = !!ubicacion?.id;
  const [nombre, setNombre] = useState(ubicacion?.nombre || "");
  // Con una sola planta no se pregunta: la base asigna la principal
  const [plantaId, setPlantaId] = useState(ubicacion?.planta_id || plantas[0]?.id || "");
  const [lat, setLat] = useState(ubicacion?.lat != null ? String(ubicacion.lat) : "");
  const [lng, setLng] = useState(ubicacion?.lng != null ? String(ubicacion.lng) : "");
  const [radio, setRadio] = useState(ubicacion?.radio || 150);
  const [modo, setModo] = useState("direccion");
  const [error, setError] = useState(null);

  // Dirección
  const [addressQuery, setAddressQuery] = useState("");
  const [addressResults, setAddressResults] = useState([]);
  const [addressLoading, setAddressLoading] = useState(false);

  // Plus Code
  const [plusCode, setPlusCode] = useState("");

  // Link de Maps
  const [mapaUrl, setMapaUrl] = useState("");

  // GPS
  const [gpsLoading, setGpsLoading] = useState(false);

  const latNum = parseFloat(lat);
  const lngNum = parseFloat(lng);
  const latValid = !isNaN(latNum) && latNum >= -90 && latNum <= 90;
  const lngValid = !isNaN(lngNum) && lngNum >= -180 && lngNum <= 180;
  const hasCoords = latValid && lngValid;
  const canSave = nombre.trim() && hasCoords;

  const setCoords = (newLat, newLng) => {
    setLat(String(parseFloat(newLat).toFixed(6)));
    setLng(String(parseFloat(newLng).toFixed(6)));
    setError(null);
  };

  // Buscar dirección
  const handleAddressSearch = async () => {
    if (!addressQuery.trim()) return;
    setAddressLoading(true);
    setError(null);
    setAddressResults([]);
    try {
      // Primero intentar como link de Maps o coordenadas crudas
      const parsed = parseMapsInput(addressQuery);
      if (parsed) { setCoords(parsed.lat, parsed.lng); setAddressLoading(false); return; }
      // Intentar como Plus Code
      const pc = decodePlusCode(addressQuery);
      if (pc) { setCoords(pc.lat, pc.lng); setAddressLoading(false); return; }
      // Geocoding
      const results = await geocodeAddress(addressQuery);
      if (results.length === 0) { setError("No se encontraron resultados para esa dirección."); }
      else if (results.length === 1) { setCoords(results[0].lat, results[0].lng); if (!nombre.trim()) setNombre(results[0].label.split(",")[0]); }
      else setAddressResults(results);
    } catch (e) { console.error("Geocode error:", e); setError("Error buscando dirección. Verificá tu conexión."); }
    setAddressLoading(false);
  };

  const selectAddressResult = (r) => {
    setCoords(r.lat, r.lng);
    if (!nombre.trim()) setNombre(r.label.split(",")[0]);
    setAddressResults([]);
  };

  // Plus Code
  const handlePlusCodeDecode = () => {
    setError(null);
    const input = plusCode.trim();
    // Extraer solo la parte del Plus Code (quitar nombre de ciudad/area)
    const parts = input.split(/\s+/);
    let decoded = null;
    for (const part of parts) {
      if (part.includes("+")) { decoded = decodePlusCode(part); if (decoded) break; }
    }
    if (!decoded) decoded = decodePlusCode(input);
    if (decoded) { setCoords(decoded.lat, decoded.lng); }
    else { setError("Plus Code inválido. Formato esperado: 87GC+2G (sin la ciudad, solo el código)."); }
  };

  // Link de Maps
  const handleMapaChange = (val) => {
    setMapaUrl(val);
    if (val.length > 8) {
      const result = parseMapsInput(val);
      if (result) { setCoords(result.lat, result.lng); }
    }
  };

  // GPS del dispositivo
  const handleUseGPS = () => {
    if (!navigator?.geolocation) { setError("Tu navegador no soporta geolocalización."); return; }
    setGpsLoading(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => { setCoords(pos.coords.latitude, pos.coords.longitude); setGpsLoading(false); },
      (err) => {
        const msgs = { 1: "Permiso de ubicación denegado", 2: "No se pudo obtener ubicación", 3: "Tiempo agotado" };
        setError(msgs[err.code] || "Error GPS");
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  // Click en mapa
  const handleMapClick = (newLat, newLng) => { setCoords(newLat, newLng); };

  const handleSave = () => {
    if (!canSave) return;
    onSave({ ...(isEdit ? { id: ubicacion.id } : {}), nombre: nombre.trim(), lat: latNum, lng: lngNum, radio, ...(plantas.length > 1 && plantaId ? { planta_id: plantaId } : {}) });
  };

  const MODOS = [
    { key: "direccion", icon: "🔍", label: "Dirección" },
    { key: "mapa", icon: "🗺️", label: "Mapa" },
    { key: "pluscode", icon: "🔢", label: "Plus Code" },
    { key: "link", icon: "🔗", label: "Link" },
  ];

  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center" role="dialog" aria-modal="true" aria-label={isEdit ? "Editar ubicación" : "Nueva ubicación"}>
      <div onClick={onClose} className="absolute inset-0 bg-black/60 backdrop-blur-xs" />
      <div className="relative w-full max-w-[460px] bg-gypi-bg rounded-t-[20px] px-[18px] pt-5 pb-[30px] max-h-[90vh] overflow-y-auto border border-gypi-border">
        <div className="w-9 h-1 rounded-sm bg-gypi-mute mx-auto mb-4" aria-hidden="true" />
        <h3 className="m-0 mb-1 font-heading text-lg font-bold text-gypi-text">
          {isEdit ? "Editar ubicación" : "Nueva ubicación"}
        </h3>
        <div className="text-xs text-gypi-dim mb-4">
          {isEdit ? "Modificá los datos de esta ubicación" : "Buscá por dirección, seleccioná en el mapa, o pegá un Plus Code"}
        </div>

        {/* Nombre */}
        <div className="mb-3">
          <label className="g-label">Nombre</label>
          <input aria-label="Nombre" value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Ej: Oficina Central, Planta 2"
            className="g-input" />
        </div>

        {plantas.length > 1 && (
          <div className="mb-3">
            <label htmlFor="ubicacion-planta" className="g-label">¿De qué planta es?</label>
            <select id="ubicacion-planta" value={plantaId} onChange={e => setPlantaId(e.target.value)} className="g-input cursor-pointer">
              {plantas.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </div>
        )}

        {/* Modo toggle */}
        <div className="flex mb-3 bg-gypi-surface rounded-xl p-[3px] border border-gypi-border">
          {MODOS.map(m => (
            <button key={m.key} onClick={() => setModo(m.key)}
              aria-pressed={modo === m.key}
              className={`flex-1 py-2 rounded-[10px] border-none cursor-pointer text-[12px] font-bold font-heading transition-all min-h-11 ${modo === m.key ? "bg-gypi-cyan text-black" : "bg-transparent text-gypi-dim"}`}>
              {m.icon} {m.label}
            </button>
          ))}
        </div>

        {/* Error */}
        {error && (
          <div role="alert" className="mb-3 p-2.5 rounded-lg text-[13px] font-semibold font-body bg-gypi-red/[0.08] text-gypi-red-ink border border-gypi-red/20">
            {error}
          </div>
        )}

        {/* ── Modo Dirección ── */}
        {modo === "direccion" && (
          <div className="mb-3">
            <label className="g-label">Dirección, ciudad o lugar</label>
            <div className="flex gap-2">
              <input aria-label="Dirección, ciudad o lugar" value={addressQuery} onChange={e => setAddressQuery(e.target.value)}
                onKeyDown={e => e.key === "Enter" && handleAddressSearch()}
                placeholder="Av. Corrientes 1234, CABA"
                className="g-input flex-1" />
              <button onClick={handleAddressSearch} disabled={!addressQuery.trim() || addressLoading}
                className={`py-3 px-4 rounded-[10px] border-none text-[13px] font-bold font-heading shrink-0 min-h-11 ${addressQuery.trim() && !addressLoading ? "bg-gypi-cyan text-black cursor-pointer" : "bg-gypi-surface text-gypi-mute cursor-default"}`}>
                {addressLoading ? "..." : "Buscar"}
              </button>
            </div>
            <div className="mt-1.5 text-xs text-gypi-mute">
              También acepta: link de Google Maps, coordenadas, o Plus Code
            </div>
            {/* Resultados de búsqueda */}
            {addressResults.length > 0 && (
              <div className="mt-2 flex flex-col gap-1">
                <div className="text-xs font-bold text-gypi-dim uppercase mb-1">Seleccioná un resultado:</div>
                {addressResults.map((r, i) => (
                  <button key={i} onClick={() => selectAddressResult(r)}
                    className="text-left w-full py-2.5 px-3 rounded-lg border border-gypi-border cursor-pointer text-[12px] font-body bg-gypi-surface text-gypi-text">
                    📍 {r.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Modo Mapa interactivo ── */}
        {modo === "mapa" && (
          <div className="mb-3">
            <div className="text-xs text-gypi-dim mb-2">Tocá en el mapa para ubicar el punto de fichaje</div>
            <div className="rounded-xl overflow-hidden border border-gypi-border h-[260px]">
              <LeafletMap lat={hasCoords ? latNum : -34.6037} lng={hasCoords ? lngNum : -58.3816}
                zoom={hasCoords ? 16 : 12} radio={radio} onMapClick={handleMapClick} />
            </div>
          </div>
        )}

        {/* ── Modo Plus Code ── */}
        {modo === "pluscode" && (
          <div className="mb-3">
            <label className="g-label">Plus Code de Google Maps</label>
            <div className="flex gap-2">
              <input aria-label="Plus Code de Google Maps" value={plusCode} onChange={e => setPlusCode(e.target.value)}
                onKeyDown={e => e.key === "Enter" && handlePlusCodeDecode()}
                placeholder="Ej: 87GC+2G"
                className="g-input flex-1 font-mono" />
              <button onClick={handlePlusCodeDecode} disabled={!plusCode.trim()}
                className={`py-3 px-4 rounded-[10px] border-none text-[13px] font-bold font-heading shrink-0 min-h-11 ${plusCode.trim() ? "bg-gypi-cyan text-black cursor-pointer" : "bg-gypi-surface text-gypi-mute cursor-default"}`}>
                Decodificar
              </button>
            </div>
            <div className="mt-1.5 text-xs text-gypi-mute">
              Encontrá el Plus Code en Google Maps: tocá en el mapa → copiá el código corto (ej: 87GC+2G)
            </div>
          </div>
        )}

        {/* ── Modo Link ── */}
        {modo === "link" && (
          <div className="mb-3">
            <label className="g-label">Link de Google Maps o coordenadas</label>
            <div className="flex gap-2">
              <input aria-label="Link de Google Maps o coordenadas" value={mapaUrl} onChange={e => handleMapaChange(e.target.value)}
                onPaste={e => { const pasted = e.clipboardData.getData("text"); setTimeout(() => handleMapaChange(pasted), 0); }}
                placeholder="Pegá un link de Google Maps"
                className="g-input flex-1" />
              <button onClick={() => { const result = parseMapsInput(mapaUrl); if (result) setCoords(result.lat, result.lng); else setError("No se pudieron extraer coordenadas del link."); }}
                disabled={!mapaUrl.trim()}
                className={`py-3 px-4 rounded-[10px] border-none text-[13px] font-bold font-heading shrink-0 min-h-11 ${mapaUrl.trim() ? "bg-gypi-cyan text-black cursor-pointer" : "bg-gypi-surface text-gypi-mute cursor-default"}`}>
                Extraer
              </button>
            </div>
            <div className="mt-1.5 text-xs text-gypi-mute">
              Abrí Google Maps → click derecho → "¿Qué hay aquí?" → copiá el link
            </div>
          </div>
        )}

        {/* Botón GPS */}
        <button onClick={handleUseGPS} disabled={gpsLoading}
          className="w-full py-2.5 rounded-xl border border-gypi-border text-[14px] font-bold font-body cursor-pointer mb-3 flex items-center justify-center gap-2 bg-transparent text-gypi-cyan-ink min-h-11">
          {gpsLoading ? "Obteniendo ubicación..." : "📡 Usar mi ubicación actual"}
        </button>

        {/* Coords actuales */}
        {hasCoords && (
          <>
            <div className="flex gap-2 mb-3">
              <div className="flex-1">
                <label className="g-label">Latitud</label>
                <input aria-label="Latitud" type="number" step="any" value={lat} onChange={e => setLat(e.target.value)}
                  className="g-input font-mono" />
              </div>
              <div className="flex-1">
                <label className="g-label">Longitud</label>
                <input aria-label="Longitud" type="number" step="any" value={lng} onChange={e => setLng(e.target.value)}
                  className="g-input font-mono" />
              </div>
            </div>

            {/* Mapa preview (en modos que no son "mapa") */}
            {modo !== "mapa" && (
              <div className="mb-3 rounded-xl overflow-hidden border border-gypi-border h-[180px]">
                <LeafletMap lat={latNum} lng={lngNum} zoom={16} radio={radio} onMapClick={handleMapClick} />
              </div>
            )}
          </>
        )}

        {/* Radio */}
        <div className="mb-4">
          <label className="g-label">
            Radio de tolerancia: {radio}m
          </label>
          <input aria-label="Radio de tolerancia en metros" type="range" min={50} max={500} step={10} value={radio} onChange={e => setRadio(Number(e.target.value))}
            className="w-full accent-gypi-cyan" />
          <div className="flex justify-between text-xs text-gypi-mute mt-1">
            <span>50m</span><span>500m</span>
          </div>
        </div>

        {/* Botón guardar */}
        <Button size="lg" className="w-full" onClick={handleSave} disabled={!canSave} loading={saving}>
          {saving ? "Guardando..." : isEdit ? "Guardar cambios" : "Crear ubicación"}
        </Button>
        {!canSave && !saving && (
          <div className="mt-2 text-center text-[12px] text-gypi-dim">
            {!nombre.trim() ? "Falta ponerle un nombre." : "Falta marcar dónde queda: buscá la dirección o tocá el mapa."}
          </div>
        )}
      </div>
    </div>
  );
}

/* ═══ PANEL UBICACIONES ═══ */
