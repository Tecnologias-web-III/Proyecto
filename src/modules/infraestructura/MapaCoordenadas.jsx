import { useRef } from "react";

const LIMITES = { latMin: 8, latMax: 11.3, lngMin: -86, lngMax: -82.5 };
export default function MapaCoordenadas({ latitud, longitud, onChange }) {
  const ref = useRef(null); const lat = Number(latitud); const lng = Number(longitud); const tienePunto = Number.isFinite(lat) && Number.isFinite(lng);
  const seleccionar = (event) => { const rect = ref.current.getBoundingClientRect(); const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)); const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)); onChange({ latitud: (LIMITES.latMax - y * (LIMITES.latMax - LIMITES.latMin)).toFixed(6), longitud: (LIMITES.lngMin + x * (LIMITES.lngMax - LIMITES.lngMin)).toFixed(6) }); };
  const left = tienePunto ? ((lng - LIMITES.lngMin) / (LIMITES.lngMax - LIMITES.lngMin)) * 100 : 50; const top = tienePunto ? ((LIMITES.latMax - lat) / (LIMITES.latMax - LIMITES.latMin)) * 100 : 50;
  return <div className="coordinates-map" ref={ref} onClick={seleccionar} role="button" tabIndex={0} aria-label="Mapa de Costa Rica: haz clic para seleccionar las coordenadas" onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") seleccionar(e); }}><div className="map-grid" aria-hidden="true" /><span className="map-label map-label-north">Nicaragua</span><span className="map-label map-label-south">Panamá</span><span className="map-label map-label-west">Océano Pacífico</span><span className="map-label map-label-east">Mar Caribe</span>{tienePunto && <span className="map-marker" style={{ left: `${Math.max(2, Math.min(98, left))}%`, top: `${Math.max(2, Math.min(98, top))}%` }} />}<span className="map-instruction">Haz clic para ubicar el reporte</span></div>;
}
