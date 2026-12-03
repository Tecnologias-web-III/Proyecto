import { ExternalLink, MapPin } from "lucide-react";

const CENTRO_CR = { lat: 9.93, lng: -84.08 };

export default function MapaCoordenadas({ latitud, longitud }) {
  const lat = Number(latitud);
  const lng = Number(longitud);
  const tienePunto = latitud !== "" && longitud !== "" && Number.isFinite(lat) && Number.isFinite(lng);
  const centro = tienePunto ? { lat, lng } : CENTRO_CR;
  const delta = 0.012;
  const bbox = [centro.lng - delta, centro.lat - delta, centro.lng + delta, centro.lat + delta]
    .map((valor) => valor.toFixed(5)).join("%2C");
  const marcador = tienePunto ? `&marker=${lat.toFixed(5)}%2C${lng.toFixed(5)}` : "";
  const mapa = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik${marcador}`;
  const externo = `https://www.openstreetmap.org/?mlat=${centro.lat.toFixed(5)}&mlon=${centro.lng.toFixed(5)}#map=15/${centro.lat.toFixed(5)}/${centro.lng.toFixed(5)}`;

  return <div className="infra-map-wrap">
    <iframe className="infra-map" title="Mapa de ubicación del reporte" src={mapa} loading="lazy" />
    <div className="infra-map-caption">
      <span><MapPin size={16} aria-hidden="true" /> {tienePunto ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : "Costa Rica · selecciona las coordenadas"}</span>
      <a href={externo} target="_blank" rel="noreferrer" className="infra-map-link">Abrir mapa ampliado <ExternalLink size={14} aria-hidden="true" /></a>
    </div>
  </div>;
}
