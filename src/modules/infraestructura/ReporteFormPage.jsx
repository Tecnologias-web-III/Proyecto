import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import ConfirmDialog from "../../shared/components/ConfirmDialog";
import { subirImagen } from "../../shared/utils/storageHelper";
import { useAuth } from "../auth/AuthContext";
import MapaCoordenadas from "./MapaCoordenadas";
import { CATEGORIAS_REPORTE, PRIORIDADES_REPORTE, esPropietarioReporte, guardarReporte, obtenerReporte } from "./infraestructuraData";

const inicial = { titulo: "", descripcion: "", categoria: "Infraestructura", prioridad: "Media", latitud: "", longitud: "", fotoURL: "" };

export default function ReporteFormPage() {
  const { user } = useAuth(); const { reporteId } = useParams(); const navigate = useNavigate(); const editando = Boolean(reporteId);
  const [form, setForm] = useState(inicial); const [archivo, setArchivo] = useState(null); const [confirmar, setConfirmar] = useState(false); const [ocupado, setOcupado] = useState(false); const [cargando, setCargando] = useState(editando); const [error, setError] = useState("");
  useEffect(() => { if (!reporteId) return undefined; obtenerReporte(reporteId).then((reporte) => { if (reporte && esPropietarioReporte(reporte, user)) setForm({ ...inicial, ...reporte, prioridad: reporte.prioridad || reporte.severidad || "Media" }); else setError("Solo el usuario que creó el reporte puede editarlo."); setCargando(false); }).catch(() => { setError("No se pudo cargar el reporte."); setCargando(false); }); return undefined; }, [reporteId, user]);
  const cambiar = (evento) => setForm((actual) => ({ ...actual, [evento.target.name]: evento.target.value }));
  const validar = () => { if (!form.titulo.trim() || !form.descripcion.trim() || !form.latitud || !form.longitud) return "Completa los campos y las coordenadas de ubicación."; if (!editando && !archivo) return "La foto es obligatoria para crear un reporte."; return ""; };
  const solicitarGuardado = (evento) => { evento.preventDefault(); const mensaje = validar(); if (mensaje) setError(mensaje); else { setError(""); setConfirmar(true); } };
  const guardar = async () => { setOcupado(true); setError(""); try { const fotoURL = archivo ? await subirImagen(archivo, "reportes") : form.fotoURL; const id = await guardarReporte(user.uid, { ...form, fotoURL }, reporteId); navigate(`/infraestructura/reportes/${id}`, { replace: true }); } catch (e) { setError(e.message || "No se pudo guardar el reporte."); setOcupado(false); setConfirmar(false); } };

  if (cargando) return <section className="page-container"><p role="status">Cargando reporte…</p></section>;
  if (editando && error) return <section className="page-container infraestructura-page"><div className="placeholder-card infra-denied"><h1>No tienes permiso para editar este reporte</h1><p className="alert-error" role="alert">{error}</p><Link className="infra-back-link" to="/infraestructura/reportes"><ArrowLeft size={17} /> Volver a reportes</Link></div></section>;

  return <section className="page-container infraestructura-page infra-form-page">
    <header className="infra-form-header"><Link className="infra-back-link" to="/infraestructura/reportes"><ArrowLeft size={17} /> Volver a reportes</Link><h1>{editando ? "Editar reporte" : "Nuevo reporte"}</h1><p>Registra una incidencia con evidencia y ubicación exacta.</p></header>
    <form className="placeholder-card infraestructura-form" onSubmit={solicitarGuardado}>
      <div className="infra-form-grid"><label>Título<input name="titulo" value={form.titulo} onChange={cambiar} maxLength={120} required placeholder="Ej. Hueco en la vía" /></label><label>Categoría<select name="categoria" value={form.categoria} onChange={cambiar}>{CATEGORIAS_REPORTE.map((categoria) => <option key={categoria}>{categoria}</option>)}</select></label><label>Prioridad<select name="prioridad" value={form.prioridad} onChange={cambiar}>{PRIORIDADES_REPORTE.map((prioridad) => <option key={prioridad}>{prioridad}</option>)}</select></label></div>
      <label>Descripción<textarea name="descripcion" value={form.descripcion} onChange={cambiar} rows={4} maxLength={300} required placeholder="Describe el problema y cómo afecta a la comunidad." /><small className={`character-count${form.descripcion.length >= 300 ? " is-limit" : ""}`}>{form.descripcion.length}/300 caracteres</small></label>
      <fieldset><legend>Ubicación del reporte</legend><p className="text-muted">Haz clic en el mapa para colocar el punto; las coordenadas se cargarán automáticamente.</p><MapaCoordenadas latitud={form.latitud} longitud={form.longitud} onChange={(punto) => setForm((actual) => ({ ...actual, ...punto }))} /><div className="infra-form-grid infra-coordinate-grid"><label>Latitud<input name="latitud" type="number" step="any" value={form.latitud} onChange={cambiar} required placeholder="Ej. 9.9281" /></label><label>Longitud<input name="longitud" type="number" step="any" value={form.longitud} onChange={cambiar} required placeholder="Ej. -84.0907" /></label></div></fieldset>
      <label>Fotografía {editando && <small>(selecciona una nueva solo si deseas reemplazarla)</small>}<input type="file" accept="image/*" required={!editando} onChange={(evento) => setArchivo(evento.target.files?.[0] || null)} /></label>
      {form.fotoURL && <img className="infra-preview" src={form.fotoURL} alt="Evidencia actual del reporte" />}{error && <div className="alert-error" role="alert">{error}</div>}
      <div className="infra-form-actions"><Link className="btn-secondary" to="/infraestructura/reportes">Cancelar</Link><button className="btn-primary" type="submit">{editando ? "Guardar cambios" : "Registrar reporte"}</button></div>
    </form>
    <ConfirmDialog open={confirmar} title={editando ? "Confirmar edición" : "Confirmar reporte"} description={editando ? "¿Deseas guardar los cambios de este reporte?" : "¿Deseas registrar este reporte con estado Pendiente?"} confirmLabel={ocupado ? "Guardando…" : "Confirmar"} confirmDisabled={ocupado} onConfirm={guardar} onCancel={() => !ocupado && setConfirmar(false)} />
  </section>;
}

