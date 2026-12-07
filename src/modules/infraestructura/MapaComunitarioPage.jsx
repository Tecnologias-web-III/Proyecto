import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import MapaCoordenadas from "./MapaCoordenadas";
import { ESTADOS_REPORTE, observarReportes } from "./infraestructuraData";

const colores = { Alta: "#b33b3b", Media: "#c17c18", Baja: "#137a6b" };

export default function MapaComunitarioPage() {
  const [reportes, setReportes] = useState([]); const [cargando, setCargando] = useState(true); const [error, setError] = useState("");
  useEffect(() => observarReportes((items) => { setReportes(items); setCargando(false); }, () => { setError("No se pudieron cargar los reportes."); setCargando(false); }), []);
  const activos = useMemo(() => reportes.filter((reporte) => (reporte.estado || "Pendiente") !== ESTADOS_REPORTE[2] && Number.isFinite(Number(reporte.latitud)) && Number.isFinite(Number(reporte.longitud))), [reportes]);
  return <section className="page-container infraestructura-page"><header className="page-header"><div><Link className="infra-back-link" to="/infraestructura/reportes">← Volver a reportes</Link><h1>Mapa comunitario</h1><p>Consulta las incidencias activas y su severidad.</p></div></header>{error && <div className="alert-error" role="alert">{error}</div>}{cargando ? <p role="status">Cargando mapa…</p> : <><section className="placeholder-card infra-community-map"><MapaCoordenadas marcadores={activos} /><div className="infra-map-legend"><span><i style={{ background: colores.Alta }} /> Alta</span><span><i style={{ background: colores.Media }} /> Media</span><span><i style={{ background: colores.Baja }} /> Baja</span></div></section><section className="infra-community-list"><h2>{activos.length} reporte{activos.length === 1 ? "" : "s"} activo{activos.length === 1 ? "" : "s"}</h2>{activos.map((reporte) => <Link className="placeholder-card community-report" key={reporte.id} to={`/infraestructura/reportes/${reporte.id}`}><span className="community-dot" style={{ background: colores[reporte.prioridad || reporte.severidad] || colores.Media }} /><div><strong>{reporte.titulo}</strong><small>{reporte.categoria} · {reporte.prioridad || reporte.severidad || "Media"} · {reporte.estado || "Pendiente"}</small></div></Link>)}{!activos.length && <div className="placeholder-card infra-empty">No hay reportes activos con coordenadas.</div>}</section></>}</section>;
}
