import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarPlus, CircleX, ExternalLink, MapPin, Pencil, Trash2 } from "lucide-react";
import ConfirmDialog from "../../shared/components/ConfirmDialog";
import { useAuth } from "../auth/AuthContext";
import NutricionNav, { useNutricionBasePath } from "./NutricionNav";
import {
  ESTADOS_CITA, analizarCancelacion, cancelarCita, claseEstadoCita,
  eliminarCita, formatearFechaCita, normalizarTexto, observarCitas, urlsMapa,
} from "./nutricionData";
import "./nutricion.css";

export default function CitasListPage() {
  const { user } = useAuth();
  const basePath = useNutricionBasePath();
  const [citas, setCitas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState(false);
  const [estadoFiltro, setEstadoFiltro] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [mapaId, setMapaId] = useState(null);
  const [aCancelar, setACancelar] = useState(null);
  const [aEliminar, setAEliminar] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);

  useEffect(() => {
    if (!user?.uid) return undefined;
    setCargando(true);
    return observarCitas(
      user.uid,
      (lista) => { setCitas(lista); setCargando(false); setErrorCarga(false); },
      () => { setErrorCarga(true); setCargando(false); },
    );
  }, [user?.uid]);

  const estadosDisponibles = useMemo(() => {
    const extras = citas.map((c) => c.estado).filter((e) => e && !ESTADOS_CITA.includes(e));
    return [...ESTADOS_CITA, ...new Set(extras)];
  }, [citas]);

  const filtradas = useMemo(() => {
    const q = normalizarTexto(busqueda);
    return citas.filter((c) =>
      (!estadoFiltro || normalizarTexto(c.estado) === normalizarTexto(estadoFiltro)) &&
      (!q || normalizarTexto([c.nombreEspecialista, c.especialista, c.clinica, c.motivo, c.nombrePaciente].join(" ")).includes(q)),
    );
  }, [citas, estadoFiltro, busqueda]);

  const pendientes = citas.filter((c) => normalizarTexto(c.estado) === "pendiente").length;
  const completadas = citas.filter((c) => ["completada", "resuelta", "cerrada"].includes(normalizarTexto(c.estado))).length;
  const ultimoImc = citas.find((c) => c.imc !== null && c.imc !== undefined);
  const infoCanc = aCancelar ? analizarCancelacion(aCancelar.fechaCita, aCancelar.horaCita) : null;

  async function confirmarCancelacion() {
    if (!aCancelar || ocupado) return;
    setOcupado(true);
    try {
      const msg = infoCanc?.tardia ? "Cancelada con menos de 24 horas de anticipación." : "Cancelada por el ciudadano.";
      await cancelarCita(aCancelar.id, msg);
      setAviso({ texto: infoCanc?.tardia ? "Cita cancelada (aviso de cancelación tardía registrado)." : "Cita cancelada." });
    } catch {
      setAviso({ error: true, texto: "No se pudo cancelar la cita." });
    } finally {
      setACancelar(null);
      setOcupado(false);
    }
  }

  async function confirmarEliminacion() {
    if (!aEliminar || ocupado) return;
    setOcupado(true);
    try {
      await eliminarCita(aEliminar.id);
      setAviso({ texto: "Cita eliminada." });
    } catch {
      setAviso({ error: true, texto: "No se pudo eliminar la cita." });
    } finally {
      setAEliminar(null);
      setOcupado(false);
    }
  }

  return (
    <section className="page-container nutricion-page">
      <header className="nutricion-header">
        <div>
          <h1>Citas y Progreso Nutricional</h1>
          <p>Gestiona tus citas, calcula tu IMC automático, guarda fotografías y ubica tu clínica.</p>
        </div>
        <Link to={`${basePath}/nueva`} className="btn-primary">
          <CalendarPlus size={18} aria-hidden="true" /> Agendar cita
        </Link>
      </header>
      <NutricionNav />

      <section className="nutricion-kpis" aria-label="Resumen nutricional">
        <article className="placeholder-card nutricion-kpi"><span>Total citas</span><strong>{cargando ? "…" : citas.length}</strong><small>Historial</small></article>
        <article className="placeholder-card nutricion-kpi"><span>Pendientes</span><strong>{cargando ? "…" : pendientes}</strong><small>Por atender</small></article>
        <article className="placeholder-card nutricion-kpi"><span>Completadas</span><strong>{cargando ? "…" : completadas}</strong><small>Finalizadas</small></article>
        <article className="placeholder-card nutricion-kpi"><span>Último IMC</span><strong>{cargando ? "…" : (ultimoImc ? ultimoImc.imc : "—")}</strong><small>{ultimoImc?.categoriaImc || "Sin medición"}</small></article>
      </section>

      {aviso && <div className={aviso.error ? "alert-error" : "alert-success"} role={aviso.error ? "alert" : "status"}>{aviso.texto}</div>}

      <section className="placeholder-card nutricion-section" style={{ borderTop: 0, paddingTop: "1.5rem" }}>
        <div className="nutricion-card-head">
          <h2>Consulta de citas por estado</h2>
          <span className="text-muted">{filtradas.length} {filtradas.length === 1 ? "cita" : "citas"}</span>
        </div>
        <div className="nutricion-grid">
          <label className="nutricion-field">Estado
            <select value={estadoFiltro} onChange={(e) => setEstadoFiltro(e.target.value)}>
              <option value="">Todos los estados</option>
              {estadosDisponibles.map((est) => <option key={est} value={est}>{est}</option>)}
            </select>
          </label>
          <label className="nutricion-field">Buscar especialista, clínica o motivo
            <input type="search" placeholder="Ej: Sofía, Orotina..." value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
          </label>
        </div>

        {cargando && <p role="status">Cargando citas…</p>}
        {errorCarga && <div className="alert-error" role="alert">No se pudieron cargar las citas.</div>}
        {!cargando && !errorCarga && !filtradas.length && (
          <div className="nutricion-empty">{citas.length ? "Ninguna cita coincide con los filtros." : "Todavía no tienes citas registradas."}</div>
        )}

        {!cargando && !errorCarga && filtradas.length > 0 && (
          <div className="nutricion-citas-grid">
            {filtradas.map((cita) => {
              const norm = normalizarTexto(cita.estado);
              const cerrada = ["cancelada", "completada", "resuelta", "cerrada"].includes(norm);
              const mapa = urlsMapa(cita.latitud, cita.longitud);
              const verMapa = mapaId === cita.id;
              return (
                <article className="placeholder-card nutricion-cita-card" key={cita.id}>
                  <div className="nutricion-cita-top">
                    <div>
                      <h3>{cita.nombreEspecialista || cita.especialista || "Especialista"}</h3>
                      <small className="text-muted">{formatearFechaCita(cita.fechaCita, cita.horaCita)}</small>
                    </div>
                    <span className={`nutricion-badge ${claseEstadoCita(cita.estado)}`}>{cita.estado || "Pendiente"}</span>
                  </div>
                  <div className="nutricion-cita-meta">
                    <p><strong>Paciente:</strong> {cita.nombrePaciente || "—"}</p>
                    <p><strong>Motivo:</strong> {cita.motivo || cita.descripcion || "—"}</p>
                    {cita.clinica && <p><strong>Clínica:</strong> {cita.clinica}</p>}
                    {cita.imc !== null && cita.imc !== undefined && (
                      <p><strong>IMC:</strong> {cita.imc} ({cita.categoriaImc}) · {cita.peso} kg / {cita.estatura} m</p>
                    )}
                  </div>
                  {(cita.fotoURL || cita.imagenUrl) && (
                    <img src={cita.fotoURL || cita.imagenUrl} alt={cita.tipoFoto || "Fotografía"} className="nutricion-thumb" />
                  )}
                  {(cita.indicacionesSeguimiento || cita.observacionTecnica) && (
                    <div className="nutricion-feedback"><strong>Centro de Salud:</strong> {cita.indicacionesSeguimiento || cita.observacionTecnica}</div>
                  )}
                  {verMapa && mapa.embed && (
                    <div>
                      <iframe title={`Mapa de ${cita.clinica}`} src={mapa.embed} className="nutricion-map" loading="lazy" />
                      <a href={mapa.externo} target="_blank" rel="noreferrer" className="nutricion-btn-sm">Abrir mapa <ExternalLink size={14} aria-hidden="true" /></a>
                    </div>
                  )}
                  <div className="nutricion-actions">
                    <Link to={`${basePath}/editar/${cita.id}`} className="nutricion-btn-sm"><Pencil size={14} aria-hidden="true" /> Editar</Link>
                    {mapa.embed && (
                      <button type="button" className="nutricion-btn-sm" onClick={() => setMapaId(verMapa ? null : cita.id)}>
                        <MapPin size={14} aria-hidden="true" /> {verMapa ? "Ocultar" : "Clínica"}
                      </button>
                    )}
                    {!cerrada && (
                      <button type="button" className="nutricion-btn-sm is-danger" disabled={ocupado} onClick={() => setACancelar(cita)}>
                        <CircleX size={14} aria-hidden="true" /> Cancelar
                      </button>
                    )}
                    <button type="button" className="nutricion-btn-sm is-danger" disabled={ocupado} onClick={() => setAEliminar(cita)}>
                      <Trash2 size={14} aria-hidden="true" /> Eliminar
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(aCancelar)} danger={Boolean(infoCanc?.tardia)} confirmDisabled={ocupado}
        title={infoCanc?.tardia ? "Alerta de cancelación tardía (< 24 h)" : "Cancelar cita"}
        description={aCancelar ? (infoCanc?.tardia
          ? `Atención: ${infoCanc.texto} (menos de 24 h de anticipación). ¿Confirmas cancelarla?`
          : `¿Deseas cancelar la cita del ${formatearFechaCita(aCancelar.fechaCita, aCancelar.horaCita)}?`) : undefined}
        confirmLabel={ocupado ? "Cancelando…" : "Confirmar"} cancelLabel="Mantener cita"
        onConfirm={confirmarCancelacion} onCancel={() => { if (!ocupado) setACancelar(null); }}
      />
      <ConfirmDialog
        open={Boolean(aEliminar)} danger confirmDisabled={ocupado} title="Eliminar cita"
        description={aEliminar ? `Se eliminará la cita del ${formatearFechaCita(aEliminar.fechaCita, aEliminar.horaCita)}.` : undefined}
        confirmLabel={ocupado ? "Eliminando…" : "Eliminar"} cancelLabel="Conservar"
        onConfirm={confirmarEliminacion} onCancel={() => { if (!ocupado) setAEliminar(null); }}
      />
    </section>
  );
}
