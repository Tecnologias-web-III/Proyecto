import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import NutricionNav, { useNutricionBasePath } from "./NutricionNav";
import {
  especialidadCoincideConSolicitud, fechaHoyCR, guardarCita, observarEspecialistas,
  obtenerCitaPorId, validarFormularioCita,
} from "./nutricionData";
import "./nutricion.css";

const HORAS_SOLICITUD = Array.from({ length: 17 }, (_, indice) => {
  const minutosDelDia = 8 * 60 + indice * 30;
  const hora = String(Math.floor(minutosDelDia / 60)).padStart(2, "0");
  const minutos = String(minutosDelDia % 60).padStart(2, "0");
  return `${hora}:${minutos}`;
});

export default function CitaFormPage() {
  const { citaId } = useParams();
  const esEdicion = Boolean(citaId);
  const location = useLocation();
  const navigate = useNavigate();
  const basePath = useNutricionBasePath();
  const { user, userData } = useAuth();
  const [tipoConsulta, setTipoConsulta] = useState(
    location.state?.tipoConsulta === "Medicina General" ? "Medicina General" : "Nutrición Clínica",
  );
  const [prioridad, setPrioridad] = useState("Normal");
  const [doctorPreferidoId, setDoctorPreferidoId] = useState("");
  const [especialistas, setEspecialistas] = useState([]);
  const [fecha, setFecha] = useState(fechaHoyCR());
  const [horaDesde, setHoraDesde] = useState("");
  const [horaHasta, setHoraHasta] = useState("");
  const [motivo, setMotivo] = useState(typeof location.state?.motivo === "string" ? location.state.motivo : "");
  const [cargandoCita, setCargandoCita] = useState(esEdicion);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => observarEspecialistas(setEspecialistas, () => setEspecialistas([])), []);

  const especialistasDisponibles = useMemo(
    () => especialistas.filter((esp) =>
      esp.activo !== false && especialidadCoincideConSolicitud(esp.especialidad, tipoConsulta)),
    [especialistas, tipoConsulta],
  );

  useEffect(() => {
    if (!doctorPreferidoId || !especialistas.length) return;
    const sigueDisponible = especialistasDisponibles.some((esp) => esp.id === doctorPreferidoId);
    if (!sigueDisponible) setDoctorPreferidoId("");
  }, [doctorPreferidoId, especialistas.length, especialistasDisponibles]);

  useEffect(() => {
    if (!esEdicion || !user?.uid) return undefined;
    let activo = true;
    obtenerCitaPorId(citaId).then((cita) => {
      if (!activo) return;
      if (!cita || (cita.usuarioId || cita.userId) !== user.uid || cita.estado !== "Pendiente") {
        setError("No encontramos esta solicitud o ya no se puede editar.");
      } else {
        setTipoConsulta(cita.tipoConsulta === "Nutrición" ? "Nutrición Clínica" : cita.tipoConsulta || "Nutrición Clínica");
        setPrioridad(["Normal", "Media", "Alta"].includes(cita.prioridad) ? cita.prioridad : "Normal");
        setDoctorPreferidoId(cita.doctorPreferidoId || "");
        setFecha(cita.fecha || cita.fechaCita || fechaHoyCR());
        setHoraDesde(cita.horaDesde || "");
        setHoraHasta(cita.horaHasta || "");
        setMotivo(cita.motivo || "");
      }
      setCargandoCita(false);
    }).catch(() => {
      if (activo) {
        setError("No pudimos cargar tu solicitud.");
        setCargandoCita(false);
      }
    });
    return () => { activo = false; };
  }, [citaId, esEdicion, user?.uid]);

  async function enviar(event) {
    event.preventDefault();
    if (guardando || !user?.uid) return;
    const mensaje = validarFormularioCita({ tipoConsulta, prioridad, fecha, horaDesde, horaHasta, motivo });
    if (mensaje) {
      setError(mensaje);
      return;
    }
    setGuardando(true);
    setError("");
    try {
      const doctorPreferido = especialistasDisponibles.find((esp) => esp.id === doctorPreferidoId) || null;
      const resultado = await guardarCita(user.uid, {
        nombrePaciente: userData?.nombre || user?.displayName || user?.email || "Paciente",
        correoPaciente: userData?.correo || user?.email || "",
        tipoConsulta,
        prioridad,
        doctorPreferidoId: doctorPreferido?.id || "",
        doctorPreferidoNombre: doctorPreferido?.nombre || "",
        fecha,
        horaDesde,
        horaHasta,
        motivo,
      }, esEdicion ? citaId : null);
      navigate(basePath, {
        replace: true,
        state: {
          mensajeCita: resultado.estado === "En Revisión"
            ? "No había cupos libres en ese horario, así que tu solicitud pasó a revisión."
            : "¡Listo! Tu solicitud se envió. Recepción revisará tu horario y te confirmará la cita.",
        },
      });
    } catch (errorGuardar) {
      setError(errorGuardar.message || "No pudimos enviar tu solicitud. Intenta de nuevo.");
      setGuardando(false);
    }
  }

  return (
    <section className="page-container nutricion-page nutricion-salud-page">
      <header className="nutricion-header">
        <div>
          <Link to={basePath} className="nutricion-btn-sm">Volver</Link>
          <h1>{esEdicion ? "Editar solicitud de cita" : "Agendar cita"}</h1>
          <p>Escoge el día y las horas en que puedes ir.</p>
        </div>
      </header>
      <NutricionNav />

      {cargandoCita ? <div className="placeholder-card"><p role="status">Cargando solicitud…</p></div> : (
        <form className="placeholder-card nutricion-form" onSubmit={enviar}>
          {error && <div className="alert-error" role="alert">{error}</div>}
          <fieldset disabled={guardando}>
            <div className="nutricion-grid">
              <label className="nutricion-field">Tipo de consulta
                <select required value={tipoConsulta} onChange={(event) => setTipoConsulta(event.target.value)}>
                  <option>Nutrición Clínica</option>
                  <option>Medicina General</option>
                </select>
              </label>
              <label className="nutricion-field">Especialista (opcional)
                <select value={doctorPreferidoId} onChange={(event) => setDoctorPreferidoId(event.target.value)}>
                  <option value="">Cualquiera disponible</option>
                  {especialistasDisponibles.map((esp) => (
                    <option key={esp.id} value={esp.id}>
                      {esp.nombre}{esp.codigoProfesional ? ` (${esp.codigoProfesional})` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="nutricion-field">Prioridad
                <select required value={prioridad} onChange={(event) => setPrioridad(event.target.value)}>
                  <option>Normal</option>
                  <option>Media</option>
                  <option>Alta</option>
                </select>
              </label>
            </div>
            <div className="nutricion-grid">
              <label className="nutricion-field">Fecha
                <input
                  type="date"
                  required
                  min={fechaHoyCR()}
                  value={fecha}
                  onChange={(event) => setFecha(event.target.value)}
                />
              </label>
              <label className="nutricion-field">Desde las
                <select required value={horaDesde} onChange={(event) => setHoraDesde(event.target.value)}>
                  <option value="">Elegir hora</option>
                  {HORAS_SOLICITUD.map((hora) => <option key={hora} value={hora}>{hora}</option>)}
                </select>
              </label>
              <label className="nutricion-field">Hasta las
                <select required value={horaHasta} onChange={(event) => setHoraHasta(event.target.value)}>
                  <option value="">Elegir hora</option>
                  {HORAS_SOLICITUD.map((hora) => <option key={hora} value={hora}>{hora}</option>)}
                </select>
              </label>
            </div>
            <label className="nutricion-field">Motivo de la consulta
              <textarea rows={4} maxLength={300} required value={motivo} onChange={(event) => setMotivo(event.target.value)} />
              <span className="nutricion-character-count">{motivo.length} / 300 caracteres</span>
            </label>
            <div className="nutricion-actions">
              <button type="submit" className="btn-primary" disabled={guardando}>
                {guardando ? "Enviando…" : esEdicion ? "Guardar cambios" : "Enviar solicitud"}
              </button>
              <Link to={basePath} className="btn-secondary">Cancelar</Link>
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}
