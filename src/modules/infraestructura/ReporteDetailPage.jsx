import { useEffect, useState } from "react";
import { ArrowLeft, Maximize2, X } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import ConfirmDialog from "../../shared/components/ConfirmDialog";
import { useAuth } from "../auth/AuthContext";
import { confirmarIncidencia, eliminarReporte, esPropietarioReporte, fechaVisible, obtenerReporte } from "./infraestructuraData";
import ReportesPdfView from "./ReportesPdfView";

export default function ReporteDetailPage() {
  const { user } = useAuth();
  const { reporteId } = useParams();
  const navigate = useNavigate();
  const [reporte, setReporte] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [eliminar, setEliminar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [imagenAmpliada, setImagenAmpliada] = useState(false);
  const [confirmandoIncidencia, setConfirmandoIncidencia] = useState(false);
  const [errorConfirmacion, setErrorConfirmacion] = useState("");

  useEffect(() => {
    obtenerReporte(reporteId).then(setReporte).catch(() => setReporte(null)).finally(() => setCargando(false));
  }, [reporteId]);

  useEffect(() => {
    if (!imagenAmpliada) return undefined;
    const cerrarConEscape = (event) => { if (event.key === "Escape") setImagenAmpliada(false); };
    document.addEventListener("keydown", cerrarConEscape);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", cerrarConEscape);
      document.body.style.overflow = "";
    };
  }, [imagenAmpliada]);

  const esMio = esPropietarioReporte(reporte, user);
  const confirmar = async () => {
    if (!esMio) return;
    setOcupado(true);
    try {
      await eliminarReporte(reporteId, user.uid);
      navigate("/infraestructura/reportes", { replace: true });
    } catch {
      setOcupado(false);
    }
  };
  const vecinosConfirmaron = reporte?.vecinosConfirmaron || [];
  const yaConfirmo = Boolean(user?.uid && vecinosConfirmaron.includes(user.uid));
  const confirmarComoVecino = async () => {
    if (yaConfirmo || confirmandoIncidencia) return;
    setConfirmandoIncidencia(true); setErrorConfirmacion("");
    try {
      const confirmaciones = await confirmarIncidencia(reporteId, user.uid);
      setReporte((actual) => ({ ...actual, vecinosConfirmaron: confirmaciones }));
    } catch (error) { setErrorConfirmacion(error.message || "No se pudo confirmar la incidencia."); }
    finally { setConfirmandoIncidencia(false); }
  };

  if (cargando) return <section className="page-container"><p>Cargando reporte…</p></section>;
  if (!reporte) return <section className="page-container"><div className="placeholder-card"><h1>Reporte no encontrado</h1><Link className="infra-back-link" to="/infraestructura/reportes"><ArrowLeft size={17} /> Volver a reportes</Link></div></section>;

  return (
    <section className="page-container infraestructura-page">
      <Link className="infra-back-link" to="/infraestructura/reportes"><ArrowLeft size={17} /> Volver a reportes</Link>
      <article className="placeholder-card infra-detail">
        <div>
          <span className="infra-badge">{reporte.estado || "Pendiente"}</span>
          <h1>{reporte.titulo}</h1>
          <p className="text-muted">{reporte.categoria} · Prioridad {reporte.prioridad || reporte.severidad || "Media"} · Registrado {fechaVisible(reporte.creadoEn)}</p>
          <h2>Descripción</h2>
          <p>{reporte.descripcion}</p>
          <h2>Ubicación</h2>
          <p>{reporte.latitud}, {reporte.longitud}</p>
          <div className="infra-confirmation-box">
            <div><strong>{vecinosConfirmaron.length}</strong><span>Vecino{vecinosConfirmaron.length === 1 ? "" : "s"} afectado{vecinosConfirmaron.length === 1 ? "" : "s"}</span></div>
            <button type="button" className="btn-secondary" disabled={yaConfirmo || confirmandoIncidencia} onClick={confirmarComoVecino}>{yaConfirmo ? "Ya confirmaste esta incidencia" : confirmandoIncidencia ? "Guardando…" : "+1 Vecino afectado"}</button>
          </div>
          {errorConfirmacion && <p className="alert-error" role="alert">{errorConfirmacion}</p>}
          <div className="infra-actions"><ReportesPdfView reporte={reporte} />{esMio && <><Link className="btn-primary" to={`/infraestructura/reportes/editar/${reporte.id}`}>Editar reporte</Link><button className="btn-danger" onClick={() => setEliminar(true)}>Eliminar reporte</button></>}</div>
        </div>
        {reporte.fotoURL && (
          <button type="button" className="infra-image-button" onClick={() => setImagenAmpliada(true)} aria-label="Ampliar imagen del reporte">
            <img src={reporte.fotoURL} alt={`Evidencia de ${reporte.titulo}`} />
            <span><Maximize2 size={16} /> Clic para ampliar</span>
          </button>
        )}
      </article>
      <ConfirmDialog open={eliminar} title="Eliminar reporte" description="¿Deseas eliminar este reporte?" danger confirmLabel={ocupado ? "Eliminando…" : "Eliminar"} confirmDisabled={ocupado} onConfirm={confirmar} onCancel={() => !ocupado && setEliminar(false)} />
      {imagenAmpliada && (
        <div className="infra-image-modal" role="dialog" aria-modal="true" aria-label="Imagen ampliada" onClick={(event) => { if (event.target === event.currentTarget) setImagenAmpliada(false); }}>
          <button type="button" className="infra-image-close" onClick={() => setImagenAmpliada(false)} aria-label="Cerrar imagen ampliada"><X size={24} /></button>
          <img src={reporte.fotoURL} alt={`Evidencia ampliada de ${reporte.titulo}`} />
        </div>
      )}
    </section>
  );
}
