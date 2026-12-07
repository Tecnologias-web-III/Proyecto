import { useRef } from "react";
import { ExternalLink, MapPin } from "lucide-react";

const CENTRO_CR = { lat: 9.93, lng: -84.08 };
const DELTA = 0.012;

export default function MapaCoordenadas({ latitud, longitud, onChange }) {
  const ref = useRef(null);
  const lat = Number(latitud); const lng = Number(longitud);
  const tienePunto = latitud !== "" && longitud !== "" && Number.isFinite(lat) && Number.isFinite(lng);
  const centro = tienePunto ? { lat, lng } : CENTRO_CR;
  const bbox = [centro.lng - DELTA, centro.lat - DELTA, centro.lng + DELTA, centro.lat + DELTA].map((valor) => valor.toFixed(5)).join("%2C");
  const mapa = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik${tienePunto ? `&marker=${lat.toFixed(5)}%2C${lng.toFixed(5)}` : ""}`;
  const externo = `https://www.openstreetmap.org/?mlat=${centro.lat.toFixed(5)}&mlon=${centro.lng.toFixed(5)}#map=15/${centro.lat.toFixed(5)}/${centro.lng.toFixed(5)}`;
  const seleccionar = (evento) => {
    if (!onChange) return;
    const rect = ref.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (evento.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (evento.clientY - rect.top) / rect.height));
    onChange({ latitud: (centro.lat + (0.5 - y) * DELTA * 2).toFixed(6), longitud: (centro.lng + (x - 0.5) * DELTA * 2).toFixed(6) });
  };
  const markerLeft = tienePunto ? "50%" : "50%"; const markerTop = tienePunto ? "50%" : "50%";

  return <div className="infra-map-wrap" ref={ref}>
    <iframe className="infra-map" title="Mapa de ubicación del reporte" src={mapa} loading="lazy" />
    {onChange && <button type="button" className="infra-map-selector" onClick={seleccionar} aria-label="Seleccionar ubicación en el mapa">{tienePunto && <span className="infra-map-marker" style={{ left: markerLeft, top: markerTop }} />}</button>}
    <div className="infra-map-caption"><span><MapPin size={16} aria-hidden="true" /> {tienePunto ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : "Costa Rica · selecciona un punto"}</span><a href={externo} target="_blank" rel="noreferrer" className="infra-map-link">Abrir mapa ampliado <ExternalLink size={14} aria-hidden="true" /></a></div>
  </div>;
}

