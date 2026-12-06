import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { CalendarPlus, CircleX, ExternalLink, MapPin } from "lucide-react";
import ConfirmDialog from "../../shared/components/ConfirmDialog";
import { useAuth } from "../auth/AuthContext";
import NutricionNav, { useNutricionBasePath } from "./NutricionNav";
import {
  ESTADOS_CITA, aceptarHorarioPropuesto, actualizarEncargadoCaso, analizarCancelacion, cancelarCita, claseEstadoCita,
  eliminarCitaEnRevision, fechaHoyCR, formatearFechaCita, normalizarTexto,
  observarAntropometria, observarCitas, reprogramarCita, urlsMapa,
} from "./nutricionData";
import "./nutricion.css";

const PASOS_CITA = ["Solicitud Pendiente", "Cita Confirmada", "Consulta Finalizada"];
const ESTADOS_CITA_ACTIVOS = new Set(["pendiente", "en revision", "confirmada", "atendida por especialista"]);
const HORAS_REAGENDA = Array.from({ length: 17 }, (_, indice) => {
  const minutosDelDia = 8 * 60 + indice * 30;
  return `${String(Math.floor(minutosDelDia / 60)).padStart(2, "0")}:${String(minutosDelDia % 60).padStart(2, "0")}`;
});

function StepperCita({ cita }) {
  const estado = normalizarTexto(cita.estado);
  const historial = Array.isArray(cita.historial) ? cita.historial : [];
  const cancelada = ["cancelada", "expirada", "rechazada", "no asistio"].includes(estado);
  const pasoActual = estado === "finalizada" || estado === "completada"
    ? 3
    : ["confirmada", "atendida por especialista"].includes(estado)
      || (cancelada && historial.some((movimiento) => normalizarTexto(movimiento.estado) === "confirmada"))
      ? 2
      : 1;
  return (
    <ol
      className={`nutricion-cita-stepper${cancelada ? " is-cancelled" : ""}`}
      style={{ "--step-progress": `${((pasoActual - 1) / 2) * 100}%` }}
      aria-label={`Progreso de la cita: ${cita.estado || "Pendiente"}`}
    >
      {PASOS_CITA.map((paso, indice) => {
        const numero = indice + 1;
        const completado = numero < pasoActual;
        const activo = numero === pasoActual && !cancelada;
        return (
          <li className={`nutricion-cita-step${completado ? " is-complete" : ""}${activo ? " is-active" : ""}`} key={paso}>
            <span className="nutricion-cita-step-number">{numero}</span>
            <span>{paso}</span>
          </li>
        );
      })}
    </ol>
  );
}

function notaSeguimientoPaciente(movimiento) {
  return String(movimiento.observacionPaciente || movimiento.mensajePaciente || movimiento.indicacionesSeguimiento || "").trim();
}

function historialCronologicoPaciente(cita) {
  const historial = Array.isArray(cita.historial)
    ? cita.historial.slice()
    : cita.historial && typeof cita.historial === "object" ? Object.values(cita.historial) : [];
  historial.sort((a, b) => {
    const tiempo = (movimiento) => movimiento.fecha?.toDate?.().getTime()
      || new Date(movimiento.fecha || 0).getTime()
      || 0;
    return tiempo(a) - tiempo(b);
  });
  return historial.filter((movimiento, indice) => {
    if (indice === 0) return true;
    const anterior = historial[indice - 1];
    return normalizarTexto(movimiento.estado) !== normalizarTexto(anterior.estado)
      || notaSeguimientoPaciente(movimiento) !== notaSeguimientoPaciente(anterior);
  });
}

function EncargadoCasoEditor({ cita, vinculos, ocupado, guardar, cancelar }) {
  const [seleccion, setSeleccion] = useState("manual");
  const [tipoVinculo, setTipoVinculo] = useState(cita.encargadoCaso?.tipoVinculo === "Adulto Mayor" ? "Adulto Mayor" : "Hijo / Encargado");
  const [nombre, setNombre] = useState(cita.encargadoCaso?.nombre || "");
  const [parentesco, setParentesco] = useState(cita.encargadoCaso?.parentesco || "");
  const [telefono, setTelefono] = useState(cita.encargadoCaso?.telefono || "");
  const [error, setError] = useState("");

  function enviar(event) {
    event.preventDefault();
    setError("");
    const familiar = seleccion === "manual"
      ? { nombre, parentesco, telefono, tipoVinculo }
      : vinculos[Number(seleccion.replace("vinculo-", ""))];
    const nombreFamiliar = String(familiar?.nombre || "").trim();
    const parentescoFamiliar = String(familiar?.parentesco || "").trim();
    const telefonoFamiliar = String(familiar?.telefono || "").trim();
    if (!nombreFamiliar || !parentescoFamiliar || !telefonoFamiliar) {
      setError("Completa nombre, parentesco y teléfono.");
      return;
    }
    guardar({
      nombre: nombreFamiliar,
      parentesco: parentescoFamiliar,
      telefono: telefonoFamiliar,
      tipoVinculo: familiar.tipoVinculo === "Adulto Mayor" ? "Adulto Mayor" : "Hijo / Encargado",
    });
  }

  return (
    <form className="nutricion-case-contact-editor" onSubmit={enviar}>
      <label className="nutricion-field">Familiar vinculado
        <select value={seleccion} onChange={(event) => setSeleccion(event.target.value)} disabled={ocupado}>
          <option value="manual">Ingresar o cambiar datos</option>
          {vinculos.map((vinculo, indice) => (
            <option value={`vinculo-${indice}`} key={`${vinculo.cedula || vinculo.nombre}-${indice}`}>
              {vinculo.nombre} · {vinculo.parentesco || vinculo.tipoVinculo}
            </option>
          ))}
        </select>
      </label>
      {seleccion === "manual" && (
        <div className="nutricion-grid nutricion-case-contact-fields">
          <label className="nutricion-field">Tipo de vínculo
            <select value={tipoVinculo} onChange={(event) => setTipoVinculo(event.target.value)} disabled={ocupado}>
              <option value="Hijo / Encargado">Hijo / Encargado</option>
              <option value="Adulto Mayor">Adulto Mayor a cargo</option>
            </select>
          </label>
          <label className="nutricion-field">Nombre
            <input maxLength={120} required value={nombre} onChange={(event) => setNombre(event.target.value)} disabled={ocupado} />
          </label>
          <label className="nutricion-field">Parentesco
            <input maxLength={60} required value={parentesco} onChange={(event) => setParentesco(event.target.value)} disabled={ocupado} />
          </label>
          <label className="nutricion-field">Teléfono
            <input type="tel" maxLength={30} required value={telefono} onChange={(event) => setTelefono(event.target.value)} disabled={ocupado} />
          </label>
        </div>
      )}
      {error && <p className="nutricion-case-contact-error" role="alert">{error}</p>}
      <div className="nutricion-actions">
        <button type="submit" className="nutricion-btn-sm" disabled={ocupado}>{ocupado ? "Guardando…" : "Guardar encargado"}</button>
        <button type="button" className="nutricion-btn-sm" onClick={cancelar} disabled={ocupado}>Cancelar</button>
      </div>
    </form>
  );
}

export default function CitasListPage() {
  const { user, userData } = useAuth();
  const basePath = useNutricionBasePath();
  const location = useLocation();
  const navigate = useNavigate();
  const [citas, setCitas] = useState([]);
  const [mediciones, setMediciones] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState(false);
  const [estadoFiltro, setEstadoFiltro] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [mapaId, setMapaId] = useState(null);
  const [aCancelar, setACancelar] = useState(null);
  const [aEliminarRevision, setAEliminarRevision] = useState(null);
  const [reagendamiento, setReagendamiento] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [encargadoEnEdicionId, setEncargadoEnEdicionId] = useState("");
  const vinculosFamiliares = Array.isArray(userData?.vinculosFamiliares)
    ? userData.vinculosFamiliares.filter((vinculo) => vinculo && typeof vinculo === "object" && vinculo.nombre)
    : [];

  useEffect(() => {
    if (!location.state?.mensajeCita) return;
    setAviso({ texto: location.state.mensajeCita });
    navigate(location.pathname, { replace: true, state: null });
  }, [location.pathname, location.state, navigate]);

  useEffect(() => {
    if (!user?.uid) return undefined;
    setCargando(true);
    return observarCitas(
      user.uid,
      (lista) => { setCitas(lista); setCargando(false); setErrorCarga(false); },
      () => { setErrorCarga(true); setCargando(false); },
    );
  }, [user?.uid]);

  useEffect(() => {
    if (!user?.uid) return undefined;
    return observarAntropometria(user.uid, setMediciones, () => setErrorCarga(true));
  }, [user?.uid]);

  const estadosDisponibles = useMemo(() => {
    const extras = citas.map((c) => c.estado).filter((e) => e && !ESTADOS_CITA.includes(e));
    return [...ESTADOS_CITA, ...new Set(extras)];
  }, [citas]);

  const filtradas = useMemo(() => {
    const q = normalizarTexto(busqueda);
    return citas.filter((c) =>
      (!estadoFiltro || normalizarTexto(c.estado) === normalizarTexto(estadoFiltro)) &&
      (!q || normalizarTexto([
        c.doctorNombre, c.especialistaNombre, c.doctorAsignadoNombre, c.doctorAsignado,
        c.tipoConsulta, c.clinica, c.motivo, c.nombrePaciente,
      ].join(" ")).includes(q)),
    );
  }, [citas, estadoFiltro, busqueda]);
  const citasFinalizadas = filtradas
    .filter((cita) => !ESTADOS_CITA_ACTIVOS.has(normalizarTexto(cita.estado)))
    .sort((a, b) => {
      const fechaOrden = (cita) => {
        const valor = cita.finalizadaEn || cita.fechaAsignada || cita.fechaCita || cita.fecha;
        const fecha = valor?.toDate ? valor.toDate() : new Date(valor || 0);
        return fecha.getTime() || 0;
      };
      return fechaOrden(b) - fechaOrden(a);
    });
  const citasEnSeguimiento = filtradas.filter((cita) => ESTADOS_CITA_ACTIVOS.has(normalizarTexto(cita.estado)));

  const pendientes = citas.filter((c) => normalizarTexto(c.estado) === "pendiente").length;
  const completadas = citas.filter((c) => ["finalizada", "completada", "resuelta", "cerrada"].includes(normalizarTexto(c.estado))).length;
  const ultimoImc = mediciones[0];
  const fechaCancelacion = aCancelar?.fechaAsignada || aCancelar?.fechaCita || aCancelar?.fecha;
  const horaCancelacion = aCancelar?.horaAsignada || aCancelar?.horaCita;
  const infoCanc = aCancelar && horaCancelacion ? analizarCancelacion(fechaCancelacion, horaCancelacion) : null;

  async function confirmarCancelacion() {
    if (!aCancelar || ocupado) return;
    setOcupado(true);
    setAviso(null);
    try {
      const msg = infoCanc?.tardia
        ? "Cancelada por el ciudadano con menos de 24 horas de anticipación."
        : "Cancelada por el ciudadano.";
      await cancelarCita(aCancelar.id, msg, user.uid);
      setAviso({ texto: infoCanc?.tardia ? "Cita cancelada (aviso de cancelación tardía registrado)." : "Cita cancelada." });
    } catch (error) {
      setAviso({ error: true, texto: error.message || "No se pudo cancelar la cita." });
    } finally {
      setACancelar(null);
      setOcupado(false);
    }
  }

  async function aceptarHorario(cita) {
    if (!user?.uid || ocupado) return;
    setOcupado(true);
    setAviso(null);
    try {
      await aceptarHorarioPropuesto(cita.id, user.uid);
      setAviso({ texto: "Aceptaste el horario propuesto. La cita quedó confirmada." });
      setReagendamiento(null);
      setACancelar(null);
      setAEliminarRevision(null);
    } catch (error) {
      setAviso({ error: true, texto: error.message || "No se pudo confirmar el horario propuesto." });
    } finally {
      setOcupado(false);
    }
  }

  async function confirmarEliminacionRevision() {
    if (!aEliminarRevision || !user?.uid || ocupado) return;
    setOcupado(true);
    setAviso(null);
    try {
      await eliminarCitaEnRevision(aEliminarRevision.id, user.uid);
      setAviso({ texto: "La cita fue eliminada." });
      setAEliminarRevision(null);
      setReagendamiento(null);
      setACancelar(null);
    } catch (error) {
      setAviso({ error: true, texto: error.message || "No se pudo eliminar la cita." });
    } finally {
      setOcupado(false);
    }
  }

  async function confirmarReagendamiento(event) {
    event.preventDefault();
    if (!reagendamiento || ocupado) return;
    setOcupado(true);
    setAviso(null);
    try {
      const resultado = await reprogramarCita(reagendamiento.cita.id, reagendamiento.fecha, reagendamiento.hora, user.uid);
      setAviso({
        texto: resultado.estado === "En Revisión"
          ? "La cita quedó En Revisión porque no hay un especialista disponible para el horario solicitado."
          : "La nueva fecha y hora se enviaron al administrador. La cita quedó Pendiente.",
      });
      setReagendamiento(null);
    } catch (error) {
      setAviso({ error: true, texto: error.message || "No se pudo reagendar la cita." });
    } finally {
      setOcupado(false);
    }
  }

  async function guardarEncargado(citaId, encargadoCaso) {
    if (!user?.uid || ocupado) return;
    setOcupado(true);
    setAviso(null);
    try {
      await actualizarEncargadoCaso(citaId, encargadoCaso, user.uid);
      setEncargadoEnEdicionId("");
      setAviso({ texto: "El acompañante del caso fue actualizado." });
    } catch (error) {
      setAviso({ error: true, texto: error.message || "No se pudo actualizar el acompañante." });
    } finally {
      setOcupado(false);
    }
  }

  function renderizarVinculoCaso(cita) {
    const abierto = encargadoEnEdicionId === cita.id;
    return (
      <>
        {cita.encargadoCaso?.nombre && (
          <p className="nutricion-case-contact-line">
            <strong>Encargado en caso:</strong>{" "}
            {[cita.encargadoCaso.nombre, cita.encargadoCaso.parentesco, cita.encargadoCaso.telefono].filter(Boolean).join(" · ")}
          </p>
        )}
        <div className="nutricion-case-contact-actions">
          <button
            type="button"
            className="nutricion-btn-sm"
            disabled={ocupado}
            aria-expanded={abierto}
            onClick={() => {
              setAviso(null);
              setEncargadoEnEdicionId(abierto ? "" : cita.id);
            }}
          >
            {abierto ? "Cerrar vínculo" : "Vincular encargado / adulto mayor"}
          </button>
        </div>
        {abierto && (
          <EncargadoCasoEditor
            key={`${cita.id}-${cita.encargadoCaso?.nombre || ""}`}
            cita={cita}
            vinculos={vinculosFamiliares}
            ocupado={ocupado}
            guardar={(encargadoCaso) => guardarEncargado(cita.id, encargadoCaso)}
            cancelar={() => setEncargadoEnEdicionId("")}
          />
        )}
      </>
    );
  }

  return (
    <section className="page-container nutricion-page">
      <header className="nutricion-header">
        <div>
          <h1>Citas y Progreso Nutricional</h1>
          <p>Consulta tus citas, su estado de atención y el historial clínico registrado por el Centro de Salud.</p>
        </div>
        <Link to={`${basePath}/nueva`} className="btn-primary">
          <CalendarPlus size={18} aria-hidden="true" /> Agendar cita
        </Link>
      </header>
      <NutricionNav />

      <section className="nutricion-kpis" aria-label="Resumen nutricional">
        <article className="placeholder-card nutricion-kpi"><span>Total citas</span><strong>{cargando ? "…" : citas.length}</strong><small>Historial</small></article>
        <article className="placeholder-card nutricion-kpi"><span>Pendientes</span><strong>{cargando ? "…" : pendientes}</strong><small>Por atender</small></article>
        <article className="placeholder-card nutricion-kpi"><span>Finalizadas</span><strong>{cargando ? "…" : completadas}</strong><small>Consultas cerradas</small></article>
        <article className="placeholder-card nutricion-kpi"><span>Último IMC</span><strong>{cargando ? "…" : (ultimoImc ? ultimoImc.imc : "—")}</strong><small>{ultimoImc?.categoriaImc || "Sin medición"}</small></article>
      </section>

      <section className="placeholder-card nutricion-section">
        <div className="nutricion-card-head">
          <h2>Historial antropométrico</h2>
          <span className="text-muted">Solo lectura</span>
        </div>
        {!mediciones.length ? (
          <div className="nutricion-empty">El Centro de Salud aún no registra mediciones.</div>
        ) : (
          <div className="nutricion-table-wrap">
            <table className="data-table">
              <thead><tr><th>Fecha</th><th>Peso</th><th>Estatura</th><th>IMC</th><th>Especialista / ente</th></tr></thead>
              <tbody>
                {mediciones.map((registro) => (
                  <tr key={registro.id}>
                    <td data-label="Fecha">{formatearFechaCita(registro.fecha)}</td>
                    <td data-label="Peso">{registro.peso} kg</td>
                    <td data-label="Estatura">{registro.estaturaCm ?? Math.round(Number(registro.estatura) * 100)} cm</td>
                    <td data-label="IMC">{registro.imc} · {registro.categoriaImc || "—"}</td>
                    <td data-label="Especialista / ente">{registro.doctorAsignadoNombre || registro.doctorAsignado || registro.registradoPor || "Centro de Salud Integral"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {aviso && <div className={aviso.error ? "alert-error" : "alert-success"} role={aviso.error ? "alert" : "status"}>{aviso.texto}</div>}

      {reagendamiento && (
        <section className="placeholder-card nutricion-section nutricion-reschedule-panel">
          <div className="nutricion-card-head">
            <h2>Reagendar cita</h2>
            <span className="text-muted">{reagendamiento.cita.doctorNombre || reagendamiento.cita.especialistaNombre || reagendamiento.cita.doctorAsignadoNombre || reagendamiento.cita.doctorAsignado || "Pendiente de asignar"}</span>
          </div>
          <p>Selecciona una nueva fecha y franja de 30 minutos. Las citas confirmadas se validan contra la agenda del especialista.</p>
          <form className="nutricion-grid nutricion-reschedule-form" onSubmit={confirmarReagendamiento}>
            <label className="nutricion-field">Nueva fecha
              <input
                type="date"
                min={fechaHoyCR()}
                required
                value={reagendamiento.fecha}
                onChange={(event) => setReagendamiento({ ...reagendamiento, fecha: event.target.value })}
              />
            </label>
            <label className="nutricion-field">Nueva franja horaria
              <select
                required
                value={reagendamiento.hora}
                onChange={(event) => setReagendamiento({ ...reagendamiento, hora: event.target.value })}
              >
                {(reagendamiento.cita.estado === "Confirmada"
                  ? HORAS_REAGENDA.filter((hora) => hora.endsWith(":00") && Number(hora.slice(0, 2)) >= 8)
                  : HORAS_REAGENDA).map((hora) => <option value={hora} key={hora}>{hora}</option>)}
              </select>
            </label>
            <div className="nutricion-actions nutricion-reschedule-actions">
              <button type="submit" className="btn-primary" disabled={ocupado}>
                {ocupado ? "Reagendando…" : "Guardar reagendamiento"}
              </button>
              <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => setReagendamiento(null)}>
                Cancelar
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="placeholder-card nutricion-section" style={{ borderTop: 0, paddingTop: "1.5rem" }}>
        <div className="nutricion-card-head">
          <h2>Citas activas y en seguimiento</h2>
          <span className="text-muted">{citasEnSeguimiento.length} {citasEnSeguimiento.length === 1 ? "cita" : "citas"}</span>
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
        {!cargando && !errorCarga && !citasEnSeguimiento.length && (
          <div className="nutricion-empty">
            {citasFinalizadas.length
              ? "No hay otras citas que coincidan con los filtros."
              : citas.length ? "Ninguna cita coincide con los filtros." : "Todavía no tienes citas registradas."}
          </div>
        )}

        {!cargando && !errorCarga && citasEnSeguimiento.length > 0 && (
          <div className="nutricion-citas-grid">
            {citasEnSeguimiento.map((cita) => {
              const norm = normalizarTexto(cita.estado);
              const cerrada = ["cancelada", "finalizada", "completada", "resuelta", "cerrada"].includes(norm);
              const cancelable = ["pendiente", "confirmada"].includes(norm);
              const pendiente = norm === "pendiente";
              const enRevision = norm === "en revision";
              const fechaAtencion = cita.fechaConfirmada || cita.fechaAsignada || cita.fechaCita || cita.fecha;
              const horaAtencion = cita.horaConfirmada || cita.horaAsignada || cita.horaCita;
              const fechaSolicitada = cita.fechaSolicitada || cita.fechaCita || cita.fecha;
              const mensajeAdministrador = cita.mensajePaciente || cita.observacionPaciente || cita.indicacionesSeguimiento;
              const mapa = urlsMapa(cita.latitud, cita.longitud);
              const verMapa = mapaId === cita.id;
              return (
                <article className="placeholder-card nutricion-cita-card" key={cita.id}>
                  <div className="nutricion-cita-top">
                    <div>
                      <h3>Seguimiento de cita</h3>
                    </div>
                    <span className={`nutricion-badge ${claseEstadoCita(cita.estado)}`}>
                      {enRevision ? "En Revisión" : pendiente ? "Pendiente de asignación" : cita.estado || "Pendiente"}
                    </span>
                  </div>
                  <StepperCita cita={cita} />
                  <span className={`nutricion-priority is-${normalizarTexto(cita.prioridad || "Normal")}`}>
                    Prioridad: {cita.prioridad || "Normal"}
                  </span>
                  <div className="nutricion-cita-data">
                    <div><strong>Paciente</strong><span>{cita.nombrePaciente || "—"}</span></div>
                    <div>
                      <strong>Consulta</strong>
                      <span>{cita.tipoConsulta || cita.area || "Nutrición"}</span>
                      {(cita.motivo || cita.descripcion) && <small>{cita.motivo || cita.descripcion}</small>}
                    </div>
                    <div className={enRevision ? "nutricion-cita-proposed-time" : undefined}>
                      <strong>Fecha y hora</strong>
                      <span>{pendiente
                        ? formatearFechaCita(fechaSolicitada)
                        : formatearFechaCita(fechaAtencion, horaAtencion)}</span>
                      {pendiente && <small>Disponible de {cita.horaDesde || "—"} a {cita.horaHasta || "—"}</small>}
                    </div>
                    <div>
                      <strong>Especialista</strong>
                      <span>{cita.doctorNombre || cita.especialistaNombre || cita.doctorAsignadoNombre || cita.doctorAsignado || "Pendiente de asignar"}</span>
                      {(cita.consultorio || cita.clinica) && (
                        <small>{[cita.consultorio, cita.clinica].filter(Boolean).join(" · ")}</small>
                      )}
                    </div>
                  </div>
                  {renderizarVinculoCaso(cita)}
                  {(cita.fotoURL || cita.imagenUrl) && (
                    <img src={cita.fotoURL || cita.imagenUrl} alt={cita.tipoFoto || "Fotografía"} className="nutricion-thumb" />
                  )}
                  {enRevision && (
                    <div className="nutricion-feedback" role="status">
                      <strong>Respuesta requerida: propuesta del Centro de Salud</strong>
                      <p>{mensajeAdministrador || "El Centro de Salud revisó tu solicitud y propone confirmar el horario indicado."}</p>
                    </div>
                  )}
                  {!enRevision && mensajeAdministrador && (
                    <div className="nutricion-feedback"><strong>Mensaje del Centro de Salud:</strong> {cita.mensajePaciente || cita.observacionPaciente || cita.indicacionesSeguimiento}</div>
                  )}
                  {(cita.evidenciaClinicaUrl || cita.evidenciaInstitucionalUrl) && (
                    <a className="nutricion-evidence-link" href={cita.evidenciaClinicaUrl || cita.evidenciaInstitucionalUrl} target="_blank" rel="noreferrer">
                      Ver evidencia clínica
                    </a>
                  )}
                  {verMapa && mapa.embed && (
                    <div>
                      <iframe title={`Mapa de ${cita.clinica}`} src={mapa.embed} className="nutricion-map" loading="lazy" />
                      <a href={mapa.externo} target="_blank" rel="noreferrer" className="nutricion-btn-sm">Abrir mapa <ExternalLink size={14} aria-hidden="true" /></a>
                    </div>
                  )}
                  <div className="nutricion-actions">
                    {mapa.embed && (
                      <button type="button" className="nutricion-btn-sm" onClick={() => setMapaId(verMapa ? null : cita.id)}>
                        <MapPin size={14} aria-hidden="true" /> {verMapa ? "Ocultar" : "Clínica"}
                      </button>
                    )}
                    {cancelable && !cerrada && (
                      <button type="button" className="nutricion-btn-sm" disabled={ocupado} onClick={() => {
                        setAviso(null);
                        setACancelar(null);
                        setAEliminarRevision(null);
                        setReagendamiento({
                          cita,
                          fecha: cita.fechaAsignada || cita.fechaCita || cita.fecha || fechaHoyCR(),
                          hora: cita.horaAsignada || cita.horaCita || cita.horaDesde || HORAS_REAGENDA[0],
                        });
                      }}>
                        Reagendar cita
                      </button>
                    )}
                    {cancelable && !cerrada && (
                      <button type="button" className="nutricion-btn-sm is-danger" disabled={ocupado} onClick={() => {
                        setAviso(null);
                        setReagendamiento(null);
                        setAEliminarRevision(null);
                        setACancelar(cita);
                      }}>
                        <CircleX size={14} aria-hidden="true" /> Cancelar
                      </button>
                    )}
                    {pendiente && (
                      <Link to={`${basePath}/editar/${cita.id}`} className="nutricion-btn-sm">
                        Editar solicitud
                      </Link>
                    )}
                    {enRevision && (
                      <>
                        <button type="button" className="nutricion-btn-sm" disabled={ocupado} onClick={() => aceptarHorario(cita)}>
                          Aceptar horario
                        </button>
                        <button
                          type="button"
                          className="nutricion-btn-sm is-danger"
                          disabled={ocupado}
                          onClick={() => {
                            setAviso(null);
                            setReagendamiento(null);
                            setACancelar(null);
                            setAEliminarRevision(cita);
                          }}
                        >
                          Cancelar
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="placeholder-card nutricion-section">
        <div className="nutricion-card-head">
          <h2>Citas Terminadas / Historial</h2>
          <span className="text-muted">{citasFinalizadas.length} {citasFinalizadas.length === 1 ? "cita" : "citas"}</span>
        </div>
        {cargando && <p role="status">Cargando citas finalizadas…</p>}
        {errorCarga && <div className="alert-error" role="alert">No se pudo cargar el historial de citas.</div>}
        {!cargando && !errorCarga && !citasFinalizadas.length && (
          <div className="nutricion-empty">No tienes citas terminadas o cerradas que coincidan con los filtros.</div>
        )}
        {!cargando && !errorCarga && citasFinalizadas.length > 0 && (
          <div className="nutricion-citas-grid nutricion-citas-grid-finalizadas">
            {citasFinalizadas.map((cita) => {
              const historial = historialCronologicoPaciente(cita);
              const fechaAtencion = cita.fechaConfirmada || cita.fechaAsignada || cita.fechaCita || cita.fecha;
              const horaAtencion = cita.horaConfirmada || cita.horaAsignada || cita.horaCita;
              const notaFinal = cita.motivo || cita.descripcion;
              return (
                <article className="placeholder-card nutricion-cita-card" key={cita.id}>
                  <div className="nutricion-cita-top">
                    <div>
                      <h3>Historial de cita</h3>
                    </div>
                    <span className={`nutricion-badge ${claseEstadoCita(cita.estado)}`}>{cita.estado || "Cerrada"}</span>
                  </div>
                  <StepperCita cita={cita} />
                  <div className="nutricion-cita-data">
                    <div><strong>Paciente</strong><span>{cita.nombrePaciente || "—"}</span></div>
                    <div>
                      <strong>Consulta</strong>
                      <span>{cita.tipoConsulta || cita.area || "Nutrición"}</span>
                      {notaFinal && <small>{notaFinal}</small>}
                    </div>
                    <div>
                      <strong>Fecha y hora</strong>
                      <span>{formatearFechaCita(fechaAtencion, horaAtencion)}</span>
                    </div>
                    <div>
                      <strong>Especialista</strong>
                      <span>{cita.doctorNombre || cita.especialistaNombre || cita.doctorAsignadoNombre || cita.doctorAsignado || "Pendiente de asignar"}</span>
                      {(cita.consultorio || cita.clinica) && (
                        <small>{[cita.consultorio, cita.clinica].filter(Boolean).join(" · ")}</small>
                      )}
                    </div>
                  </div>
                  {renderizarVinculoCaso(cita)}
                  {historial.length > 0 && (
                    <div className="nutricion-feedback nutricion-finalized-history">
                      <strong>Historial clínico</strong>
                      {historial.map((movimiento, indice) => (
                        <p key={`${movimiento.fecha || movimiento.estado}-${indice}`}>
                          <strong>{movimiento.estado || "Movimiento"}</strong>
                          {notaSeguimientoPaciente(movimiento)
                            ? ` · Seguimiento: ${notaSeguimientoPaciente(movimiento)}`
                            : ""}
                        </p>
                      ))}
                    </div>
                  )}
                  {cita.evidenciaClinicaUrl && (
                    <a className="nutricion-evidence-link" href={cita.evidenciaClinicaUrl} target="_blank" rel="noreferrer">
                      Ver evidencia clínica
                    </a>
                  )}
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
          : `¿Deseas cancelar la cita del ${formatearFechaCita(fechaCancelacion, horaCancelacion)}?`) : undefined}
        confirmLabel={ocupado ? "Cancelando…" : "Confirmar"} cancelLabel="Mantener cita"
        onConfirm={confirmarCancelacion} onCancel={() => { if (!ocupado) setACancelar(null); }}
      />
      <ConfirmDialog
        open={Boolean(aEliminarRevision)}
        danger
        title="Cancelar y eliminar cita"
        description={aEliminarRevision ? "¿Deseas eliminar esta cita de forma permanente?" : ""}
        confirmLabel={ocupado ? "Eliminando…" : "Cancelar y eliminar"}
        cancelLabel="Mantener cita"
        confirmDisabled={ocupado}
        onConfirm={confirmarEliminacionRevision}
        onCancel={() => { if (!ocupado) setAEliminarRevision(null); }}
      />
    </section>
  );
}
