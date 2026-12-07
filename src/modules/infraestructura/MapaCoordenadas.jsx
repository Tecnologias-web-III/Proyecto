import { useRef } from "react";
import { ExternalLink, MapPin } from "lucide-react";

const CENTRO_CR = { lat: 9.93, lng: -84.08 };
const SEVERIDAD_COLOR = { Alta: "#b33b3b", Media: "#c17c18", Baja: "#137a6b" };

function coordenadasMapa(marcadores) {
  const validos = marcadores.map((item) => ({ ...item, lat: Number(item.latitud), lng: Number(item.longitud) })).filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lng));
  if (!validos.length) return { centro: CENTRO_CR, delta: 0.012, puntos: [] };
  const minLat = Math.min(...validos.map((item) => item.lat)); const maxLat = Math.max(...validos.map((item) => item.lat));
  const minLng = Math.min(...validos.map((item) => item.lng)); const maxLng = Math.max(...validos.map((item) => item.lng));
  const delta = Math.max(0.012, maxLat - minLat, maxLng - minLng) * 0.7;
  return { centro: { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 }, delta, puntos: validos };
}

export default function MapaCoordenadas({ latitud, longitud, onChange, marcadores = [] }) {
  const ref = useRef(null);
  const propios = latitud !== undefined ? [{ latitud, longitud, severidad: "Alta", id: "seleccion" }] : [];
  const datos = marcadores.length ? marcadores : propios;
  const mapaDatos = coordenadasMapa(datos);
  const tienePunto = latitud !== undefined && latitud !== "" && longitud !== "" && Number.isFinite(Number(latitud)) && Number.isFinite(Number(longitud));
  const centro = tienePunto && !marcadores.length ? { lat: Number(latitud), lng: Number(longitud) } : mapaDatos.centro;
  const delta = tienePunto && !marcadores.length ? 0.012 : mapaDatos.delta;
  const bbox = [centro.lng - delta, centro.lat - delta, centro.lng + delta, centro.lat + delta].map((valor) => valor.toFixed(5)).join("%2C");
  const mapa = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik`;
  const externo = `https://www.openstreetmap.org/?mlat=${centro.lat.toFixed(5)}&mlon=${centro.lng.toFixed(5)}#map=15/${centro.lat.toFixed(5)}/${centro.lng.toFixed(5)}`;
  const seleccionar = (evento) => {
    if (!onChange) return;
    const rect = ref.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (evento.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (evento.clientY - rect.top) / rect.height));
    onChange({ latitud: (centro.lat + (0.5 - y) * delta * 2).toFixed(6), longitud: (centro.lng + (x - 0.5) * delta * 2).toFixed(6) });
  };
  const posicion = (item) => ({ left: `${50 + ((Number(item.longitud) - centro.lng) / (delta * 2)) * 100}%`, top: `${50 - ((Number(item.latitud) - centro.lat) / (delta * 2)) * 100}%` });

  return <div className="infra-map-wrap" ref={ref}>
    <iframe className="infra-map" title="Mapa de ubicación del reporte" src={mapa} loading="lazy" />
    {onChange && <button type="button" className="infra-map-selector" onClick={seleccionar} aria-label="Seleccionar ubicación en el mapa">{tienePunto && <span className="infra-map-marker" style={{ left: "50%", top: "50%" }} />}</button>}
    {!onChange && mapaDatos.puntos.map((item) => <span key={item.id} className="infra-map-marker community-marker" title={item.titulo} style={{ ...posicion(item), background: SEVERIDAD_COLOR[item.severidad] || SEVERIDAD_COLOR.Media }} />)}
    <div className="infra-map-caption"><span><MapPin size={16} aria-hidden="true" /> {onChange && tienePunto ? `${Number(latitud).toFixed(5)}, ${Number(longitud).toFixed(5)}` : onChange ? "Costa Rica · selecciona un punto" : `${mapaDatos.puntos.length} reporte${mapaDatos.puntos.length === 1 ? "" : "s"} activo${mapaDatos.puntos.length === 1 ? "" : "s"}`}</span><a href={externo} target="_blank" rel="noreferrer" className="infra-map-link">Abrir mapa ampliado <ExternalLink size={14} aria-hidden="true" /></a></div>
  </div>;
}

