import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import NutricionNav, { useNutricionBasePath } from "./NutricionNav";
import { fechaHoyCR, guardarCita, obtenerCitaPorId, validarFormularioCita } from "./nutricionData";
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
  const [fecha, setFecha] = useState(fechaHoyCR());
  const [horaDesde, setHoraDesde] = useState("");
  const [horaHasta, setHoraHasta] = useState("");
  const [motivo, setMotivo] = useState(typeof location.state?.motivo === "string" ? location.state.motivo : "");
  const [cargandoCita, setCargandoCita] = useState(esEdicion);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [incluirEncargado, setIncluirEncargado] = useState(false);
  const [vinculoSeleccionado, setVinculoSeleccionado] = useState("manual");
  const [tipoVinculoRapido, setTipoVinculoRapido] = useState("Hijo / Encargado");
  const [nombreEncargado, setNombreEncargado] = useState("");
  const [parentescoEncargado, setParentescoEncargado] = useState("");
  const [telefonoEncargado, setTelefonoEncargado] = useState("");
  const vinculosFamiliares = Array.isArray(userData?.vinculosFamiliares)
    ? userData.vinculosFamiliares.filter((vinculo) => vinculo && typeof vinculo === "object" && vinculo.nombre)
    : [];

  useEffect(() => {
    if (!esEdicion || !user?.uid) return undefined;
    let activo = true;
    obtenerCitaPorId(citaId).then((cita) => {
      if (!activo) return;
      if (!cita || (cita.usuarioId || cita.userId) !== user.uid || cita.estado !== "Pendiente") {
        setError("La solicitud no existe o ya no se puede modificar.");
      } else {
        setTipoConsulta(cita.tipoConsulta === "Nutrición" ? "Nutrición Clínica" : cita.tipoConsulta || "Nutrición Clínica");
        setPrioridad(["Normal", "Media", "Alta"].includes(cita.prioridad) ? cita.prioridad : "Normal");
        setFecha(cita.fecha || cita.fechaCita || fechaHoyCR());
        setHoraDesde(cita.horaDesde || "");
        setHoraHasta(cita.horaHasta || "");
        setMotivo(cita.motivo || "");
        if (cita.encargadoCaso && typeof cita.encargadoCaso === "object") {
          setIncluirEncargado(true);
          setVinculoSeleccionado("manual");
          setTipoVinculoRapido(cita.encargadoCaso.tipoVinculo === "Adulto Mayor" ? "Adulto Mayor" : "Hijo / Encargado");
          setNombreEncargado(cita.encargadoCaso.nombre || "");
          setParentescoEncargado(cita.encargadoCaso.parentesco || "");
          setTelefonoEncargado(cita.encargadoCaso.telefono || "");
        } else {
          setIncluirEncargado(false);
          setVinculoSeleccionado("manual");
          setTipoVinculoRapido("Hijo / Encargado");
          setNombreEncargado("");
          setParentescoEncargado("");
          setTelefonoEncargado("");
        }
      }
      setCargandoCita(false);
    }).catch(() => {
      if (activo) {
        setError("No se pudo cargar la solicitud.");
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
    let encargadoCaso = null;
    if (incluirEncargado) {
      if (vinculoSeleccionado === "manual") {
        encargadoCaso = {
          nombre: nombreEncargado.trim(),
          parentesco: parentescoEncargado.trim(),
          telefono: telefonoEncargado.trim(),
          tipoVinculo: tipoVinculoRapido,
        };
      } else {
        const indice = Number(vinculoSeleccionado.replace("vinculo-", ""));
        const vinculo = vinculosFamiliares[indice];
        if (vinculo) {
          encargadoCaso = {
            nombre: String(vinculo.nombre || "").trim(),
            parentesco: String(vinculo.parentesco || "").trim(),
            telefono: String(vinculo.telefono || "").trim(),
            tipoVinculo: vinculo.tipoVinculo === "Adulto Mayor" ? "Adulto Mayor" : "Hijo / Encargado",
          };
        }
      }
      if (!encargadoCaso?.nombre || !encargadoCaso.parentesco || !encargadoCaso.telefono) {
        setError("Completa los datos de nombre, parentesco y teléfono del acompañante.");
        return;
      }
    }
    setGuardando(true);
    setError("");
    try {
      const resultado = await guardarCita(user.uid, {
        nombrePaciente: userData?.nombre || user?.displayName || user?.email || "Paciente",
        correoPaciente: userData?.correo || user?.email || "",
        tipoConsulta,
        prioridad,
        fecha,
        horaDesde,
        horaHasta,
        motivo,
        encargadoCaso,
      }, esEdicion ? citaId : null);
      navigate(basePath, {
        replace: true,
        state: {
          mensajeCita: resultado.estado === "En Revisión"
            ? "La solicitud quedó En Revisión porque no hay especialistas con cupo en el horario solicitado."
            : "Solicitud enviada al Centro de Salud. Recepción revisará tu disponibilidad y te asignará especialista y hora.",
        },
      });
    } catch (errorGuardar) {
      setError(errorGuardar.message || "No se pudo enviar la solicitud.");
      setGuardando(false);
    }
  }

  return (
    <section className="page-container nutricion-page">
      <header className="nutricion-header">
        <div>
          <Link to={basePath} className="nutricion-btn-sm"><ArrowLeft size={16} aria-hidden="true" /> Volver a citas</Link>
          <h1>{esEdicion ? "Actualizar solicitud de cita" : "Solicitar cita de salud"}</h1>
          <p>Indica la fecha deseada y el rango horario en que puedes atender la cita.</p>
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
              <label className="nutricion-field">Prioridad de atención
                <select required value={prioridad} onChange={(event) => setPrioridad(event.target.value)}>
                  <option>Normal</option>
                  <option>Media</option>
                  <option>Alta</option>
                </select>
              </label>
            </div>
            <div className="nutricion-grid">
              <label className="nutricion-field">Fecha deseada
                <input
                  type="date"
                  required
                  min={fechaHoyCR()}
                  value={fecha}
                  onChange={(event) => setFecha(event.target.value)}
                />
              </label>
              <label className="nutricion-field">Disponible desde
                <select required value={horaDesde} onChange={(event) => setHoraDesde(event.target.value)}>
                  <option value="">Selecciona una hora</option>
                  {HORAS_SOLICITUD.map((hora) => <option key={hora} value={hora}>{hora}</option>)}
                </select>
              </label>
              <label className="nutricion-field">Disponible hasta
                <select required value={horaHasta} onChange={(event) => setHoraHasta(event.target.value)}>
                  <option value="">Selecciona una hora</option>
                  {HORAS_SOLICITUD.map((hora) => <option key={hora} value={hora}>{hora}</option>)}
                </select>
              </label>
            </div>
            <label className="nutricion-field">Motivo de consulta
              <textarea rows={4} maxLength={300} required value={motivo} onChange={(event) => setMotivo(event.target.value)} />
              <span className="nutricion-character-count">{motivo.length} / 300 caracteres</span>
            </label>
            <label className="nutricion-case-contact-toggle">
              <input
                type="checkbox"
                checked={incluirEncargado}
                onChange={(event) => setIncluirEncargado(event.target.checked)}
              />
              <span>¿Deseas incluir a un hijo, encargado o adulto mayor en este caso?</span>
            </label>
            {incluirEncargado && (
              <section className="nutricion-case-contact-editor" aria-label="Acompañante o encargado del caso">
                <label className="nutricion-field">Familiar vinculado
                  <select value={vinculoSeleccionado} onChange={(event) => setVinculoSeleccionado(event.target.value)}>
                    <option value="manual">Ingresar datos rápidos</option>
                    {vinculosFamiliares.map((vinculo, indice) => (
                      <option value={`vinculo-${indice}`} key={`${vinculo.cedula || vinculo.nombre}-${indice}`}>
                        {vinculo.nombre} · {vinculo.parentesco || vinculo.tipoVinculo}
                      </option>
                    ))}
                  </select>
                </label>
                {vinculoSeleccionado === "manual" ? (
                  <div className="nutricion-grid nutricion-case-contact-fields">
                    <label className="nutricion-field">Tipo de vínculo
                      <select value={tipoVinculoRapido} onChange={(event) => setTipoVinculoRapido(event.target.value)}>
                        <option value="Hijo / Encargado">Hijo / Encargado</option>
                        <option value="Adulto Mayor">Adulto Mayor a cargo</option>
                      </select>
                    </label>
                    <label className="nutricion-field">Nombre
                      <input maxLength={120} required value={nombreEncargado} onChange={(event) => setNombreEncargado(event.target.value)} />
                    </label>
                    <label className="nutricion-field">Parentesco
                      <input maxLength={60} required value={parentescoEncargado} onChange={(event) => setParentescoEncargado(event.target.value)} />
                    </label>
                    <label className="nutricion-field">Teléfono
                      <input type="tel" maxLength={30} required value={telefonoEncargado} onChange={(event) => setTelefonoEncargado(event.target.value)} />
                    </label>
                  </div>
                ) : (
                  <p className="nutricion-case-contact-preview">
                    {(() => {
                      const vinculo = vinculosFamiliares[Number(vinculoSeleccionado.replace("vinculo-", ""))];
                      return vinculo
                        ? [vinculo.nombre, vinculo.parentesco, vinculo.telefono].filter(Boolean).join(" · ")
                        : "Selecciona un vínculo válido.";
                    })()}
                  </p>
                )}
              </section>
            )}
            <div className="nutricion-actions">
              <button type="submit" className="btn-primary" disabled={guardando}>
                {guardando ? "Enviando…" : esEdicion ? "Actualizar solicitud" : "Enviar solicitud"}
              </button>
              <Link to={basePath} className="btn-secondary">Cancelar</Link>
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}
