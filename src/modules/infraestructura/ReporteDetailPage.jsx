import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import ConfirmDialog from "../../shared/components/ConfirmDialog";
import { useAuth } from "../auth/AuthContext";
import { eliminarReporte, esPropietarioReporte, fechaVisible, obtenerReporte } from "./infraestructuraData";

export default function ReporteDetailPage() {
  const { user } = useAuth(); const { reporteId } = useParams(); const navigate = useNavigate(); const [reporte, setReporte] = useState(null); const [cargando, setCargando] = useState(true); const [eliminar, setEliminar] = useState(false); const [ocupado, setOcupado] = useState(false);
  useEffect(() => { obtenerReporte(reporteId).then(setReporte).catch(() => setReporte(null)).finally(() => setCargando(false)); }, [reporteId]);
  const esMio = esPropietarioReporte(reporte, user);
  const confirmar = async () => { if (!esMio) return; setOcupado(true); try { await eliminarReporte(reporteId, user.uid); navigate("/infraestructura/reportes", { replace: true }); } catch { setOcupado(false); } };
  if (cargando) return <section className="page-container"><p>Cargando reporte…</p></section>;
  if (!reporte) return <section className="page-container"><div className="placeholder-card"><h1>Reporte no encontrado</h1><Link className="infra-back-link" to="/infraestructura/reportes"><ArrowLeft size={17} /> Volver a reportes</Link></div></section>;
  return <section className="page-container infraestructura-page"><Link className="infra-back-link" to="/infraestructura/reportes"><ArrowLeft size={17} /> Volver a reportes</Link><article className="placeholder-card infra-detail"><div><span className="infra-badge">{reporte.estado || "Pendiente"}</span><h1>{reporte.titulo}</h1><p className="text-muted">{reporte.categoria} · Prioridad {reporte.prioridad || reporte.severidad || "Media"} · Registrado {fechaVisible(reporte.creadoEn)}</p><h2>Descripción</h2><p>{reporte.descripcion}</p><h2>Ubicación</h2><p>{reporte.latitud}, {reporte.longitud}</p>{esMio && <div className="infra-actions"><Link className="btn-primary" to={`/infraestructura/reportes/editar/${reporte.id}`}>Editar reporte</Link><button className="btn-danger" onClick={() => setEliminar(true)}>Eliminar reporte</button></div>}</div>{reporte.fotoURL && <img src={reporte.fotoURL} alt={`Evidencia de ${reporte.titulo}`} />}</article><ConfirmDialog open={eliminar} title="Eliminar reporte" description="¿Deseas eliminar este reporte?" danger confirmLabel={ocupado ? "Eliminando…" : "Eliminar"} confirmDisabled={ocupado} onConfirm={confirmar} onCancel={() => !ocupado && setEliminar(false)} /></section>;
}
