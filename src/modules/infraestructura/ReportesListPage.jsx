import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Pencil, Plus, Trash2 } from "lucide-react";
import ConfirmDialog from "../../shared/components/ConfirmDialog";
import { useAuth } from "../auth/AuthContext";
import { CATEGORIAS_REPORTE, ESTADOS_REPORTE, PRIORIDADES_REPORTE, eliminarReporte, esPropietarioReporte, fechaVisible, observarReportes } from "./infraestructuraData";
import ReportesPdfView from "./ReportesPdfView";

export default function ReportesListPage() {
  const { user } = useAuth();
  const [reportes, setReportes] = useState([]); const [cargando, setCargando] = useState(true); const [error, setError] = useState(""); const [categoria, setCategoria] = useState(""); const [prioridad, setPrioridad] = useState(""); const [estado, setEstado] = useState(""); const [desde, setDesde] = useState(""); const [hasta, setHasta] = useState(""); const [eliminar, setEliminar] = useState(null); const [ocupado, setOcupado] = useState(false); const [mostrarTodos, setMostrarTodos] = useState(false);
  useEffect(() => observarReportes((items) => { setReportes(items); setCargando(false); }, () => { setError("No se pudieron cargar los reportes."); setCargando(false); }), []);
  const filtrados = useMemo(() => reportes.filter((item) => { const fecha = item.creadoEn?.toDate?.() || (item.fecha ? new Date(item.fecha) : null); const dia = fecha && !Number.isNaN(fecha.getTime()) ? fecha.toISOString().slice(0, 10) : ""; return (!categoria || item.categoria === categoria) && (!prioridad || (item.prioridad || item.severidad) === prioridad) && (!estado || item.estado === estado) && (!desde || dia >= desde) && (!hasta || dia <= hasta); }), [reportes, categoria, prioridad, estado, desde, hasta]);
  const visibles = mostrarTodos ? filtrados : filtrados.slice(0, 3);
  const confirmarEliminacion = async () => { if (!eliminar || !esPropietarioReporte(eliminar, user)) return; setOcupado(true); try { await eliminarReporte(eliminar.id, user.uid); setEliminar(null); } catch { setError("No se pudo eliminar el reporte."); } finally { setOcupado(false); } };

  return <section className="page-container infraestructura-page">
    <header className="page-header"><div><h1>Reportes de infraestructura</h1><p>Consulta y gestiona incidencias ciudadanas.</p></div><div className="infra-header-actions"><Link className="btn-secondary" to="/infraestructura/mapa">Mapa comunitario</Link><Link className="btn-primary" to="/infraestructura/reportes/nuevo"><Plus size={18} /> Nuevo reporte</Link></div></header>
    <section className="placeholder-card infra-section"><h2>Consultas de reportes</h2><div className="infra-filters">
      <label>Categoría<select value={categoria} onChange={(e) => setCategoria(e.target.value)}><option value="">Todas</option>{CATEGORIAS_REPORTE.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label>Prioridad<select value={prioridad} onChange={(e) => setPrioridad(e.target.value)}><option value="">Todas</option>{PRIORIDADES_REPORTE.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label>Estado<select value={estado} onChange={(e) => setEstado(e.target.value)}><option value="">Todos</option>{ESTADOS_REPORTE.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label>Desde<input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label><label>Hasta<input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
    </div></section>
    {error && <div className="alert-error" role="alert">{error}</div>}{cargando && <p role="status">Cargando reportes…</p>}
    {!cargando && !error && <div className="infra-results-bar"><p className="text-muted">{filtrados.length} reporte{filtrados.length === 1 ? "" : "s"} encontrado{filtrados.length === 1 ? "" : "s"}.</p><ReportesPdfView reportes={filtrados} filtros={[categoria, prioridad, estado].filter(Boolean).join(" · ")} /></div>}
    {!cargando && filtrados.length > 0 && <div className="infra-cards">{visibles.map((reporte) => <article className="placeholder-card infra-card" key={reporte.id}>
      {reporte.fotoURL && <img src={reporte.fotoURL} alt="" />}<div><div className="infra-card-head"><h2><Link to={`/infraestructura/reportes/${reporte.id}`}>{reporte.titulo}</Link></h2><span className="infra-badge">{reporte.estado || "Pendiente"}</span></div>
        <p>{reporte.descripcion}</p><p className="text-muted">{reporte.categoria} · Prioridad {reporte.prioridad || reporte.severidad || "Media"} · {fechaVisible(reporte.creadoEn)}</p>
        {esPropietarioReporte(reporte, user) && <div className="infra-actions"><Link className="btn-secondary" to={`/infraestructura/reportes/editar/${reporte.id}`}><Pencil size={15} /> Editar</Link><button className="btn-danger" type="button" onClick={() => setEliminar(reporte)}><Trash2 size={15} /> Eliminar</button></div>}
      </div></article>)}</div>}
    {!cargando && filtrados.length > 3 && <button type="button" className="btn-secondary infra-more-button" onClick={() => setMostrarTodos((actual) => !actual)}>{mostrarTodos ? "Mostrar menos" : `Mostrar más (${filtrados.length - 3})`}</button>}
    {!cargando && !filtrados.length && <div className="placeholder-card infra-empty">No hay reportes que coincidan con los filtros seleccionados.</div>}
    <ConfirmDialog open={Boolean(eliminar)} title="Eliminar reporte" description={eliminar ? `Se eliminará “${eliminar.titulo}”. Esta acción no se puede deshacer.` : ""} danger confirmLabel={ocupado ? "Eliminando…" : "Eliminar"} confirmDisabled={ocupado} onConfirm={confirmarEliminacion} onCancel={() => !ocupado && setEliminar(null)} />
  </section>;
}
