import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ExternalLink, MapPin, Scale } from "lucide-react";
import ConfirmDialog from "../../shared/components/ConfirmDialog";
import { subirImagen } from "../../shared/utils/storageHelper";
import { useAuth } from "../auth/AuthContext";
import NutricionNav, { useNutricionBasePath } from "./NutricionNav";
import {
  CLINICAS_SUGERIDAS, ESTADOS_CITA, PRIORIDADES_CITA, TIPOS_FOTO_NUTRICION,
  analizarCancelacion, calcularIMC, guardarCita, observarEspecialistas,
  obtenerCitaPorId, urlsMapa, validarFormularioCita,
} from "./nutricionData";
import "./nutricion.css";

const inicial = (user, userData) => {
  const c = CLINICAS_SUGERIDAS[0];
  return {
    nombrePaciente: userData?.nombre || user?.displayName || "",
    nombreEspecialista: "", motivo: "", fechaCita: "", horaCita: "09:00",
    estado: "Pendiente", prioridad: "Media", peso: "", estatura: "",
    tipoFoto: TIPOS_FOTO_NUTRICION[0], fotoURL: "",
    clinica: c.nombre, direccionClinica: c.direccion,
    latitud: String(c.lat), longitud: String(c.lng),
  };
};

const desdeCita = (cita, fallback) => ({
  nombrePaciente: cita.nombrePaciente || fallback,
  nombreEspecialista: cita.nombreEspecialista || cita.especialista || "",
  motivo: cita.motivo || cita.descripcion || "",
  fechaCita: cita.fechaCita || "", horaCita: cita.horaCita || "09:00",
  estado: cita.estado || "Pendiente", prioridad: cita.prioridad || "Media",
  peso: cita.peso ?? "", estatura: cita.estatura ?? "",
  tipoFoto: cita.tipoFoto || TIPOS_FOTO_NUTRICION[0],
  fotoURL: cita.fotoURL || cita.imagenUrl || "",
  clinica: cita.clinica || "", direccionClinica: cita.direccionClinica || "",
  latitud: cita.latitud ?? "", longitud: cita.longitud ?? "",
});

export default function CitaFormPage() {
  const { citaId } = useParams();
  const esEdicion = Boolean(citaId);
  const navigate = useNavigate();
  const basePath = useNutricionBasePath();
  const { user, userData } = useAuth();

  const [form, setForm] = useState(() => inicial(user, userData));
  const [especialistas, setEspecialistas] = useState([]);
  const [espSelect, setEspSelect] = useState("manual");
  const [clinicaPreset, setClinicaPreset] = useState(CLINICAS_SUGERIDAS[0].id);
  const [archivoFoto, setArchivoFoto] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [cargando, setCargando] = useState(esEdicion);
  const [estadoOriginal, setEstadoOriginal] = useState("Pendiente");
  const [avisoCancelacion, setAvisoCancelacion] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => observarEspecialistas(setEspecialistas, () => setEspecialistas([])), []);

  useEffect(() => {
    if (!esEdicion || !user?.uid) { setCargando(false); return undefined; }
    let activo = true;
    obtenerCitaPorId(citaId).then((cita) => {
      if (!activo) return;
      if (!cita || cita.userId !== user.uid) {
        setError("La cita no existe o no tienes permiso para editarla.");
        setCargando(false);
        return;
      }
      const preset = CLINICAS_SUGERIDAS.find((c) => c.nombre === cita.clinica);
      setClinicaPreset(preset ? preset.id : "personalizada");
      setEstadoOriginal(cita.estado || "Pendiente");
      setForm(desdeCita(cita, userData?.nombre || user?.displayName || ""));
      setPreviewUrl(cita.fotoURL || cita.imagenUrl || "");
      setCargando(false);
    }).catch(() => {
      if (activo) { setError("No se pudo cargar la cita."); setCargando(false); }
    });
    return () => { activo = false; };
  }, [esEdicion, citaId, user?.uid, user?.displayName, userData?.nombre]);

  useEffect(() => {
    if (!esEdicion && userData?.nombre) {
      setForm((f) => (f.nombrePaciente ? f : { ...f, nombrePaciente: userData.nombre }));
    }
  }, [esEdicion, userData?.nombre]);

  useEffect(() => () => { if (previewUrl.startsWith("blob:")) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const imc = calcularIMC(form.peso, form.estatura);
  const mapa = urlsMapa(form.latitud, form.longitud);
  const set = (campo, valor) => setForm((f) => ({ ...f, [campo]: valor }));

  const cambiarArchivo = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (previewUrl.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    setArchivoFoto(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const ejecutarGuardado = async () => {
    setGuardando(true);
    try {
      const fotoURL = archivoFoto ? await subirImagen(archivoFoto, "nutricion") : form.fotoURL;
      await guardarCita(user.uid, { ...form, fotoURL }, esEdicion ? citaId : null);
      navigate(basePath, { replace: true });
    } catch (err) {
      setError(err.message || "No se pudo guardar la cita nutricional.");
      setGuardando(false);
    }
  };

  const enviar = async (e) => {
    e.preventDefault();
    if (guardando || !user?.uid) return;
    const msgError = validarFormularioCita(form);
    if (msgError) { setError(msgError); return; }
    setError("");
    if (esEdicion && form.estado === "Cancelada" && estadoOriginal !== "Cancelada") {
      const info = analizarCancelacion(form.fechaCita, form.horaCita);
      if (info.tardia) { setAvisoCancelacion(info); return; }
    }
    await ejecutarGuardado();
  };

  return (
    <section className="page-container nutricion-page">
      <header className="nutricion-header">
        <div>
          <Link to={basePath} className="nutricion-btn-sm"><ArrowLeft size={16} aria-hidden="true" /> Volver a citas</Link>
          <h1>{esEdicion ? "Reprogramar o editar cita" : "Agendar cita nutricional"}</h1>
          <p>Registra tu consulta con cálculo automático de IMC, fotografía y mapa de la clínica.</p>
        </div>
      </header>
      <NutricionNav />

      {cargando ? <div className="placeholder-card"><p role="status">Cargando cita…</p></div> : (
        <form className="placeholder-card nutricion-form" onSubmit={enviar}>
          {error && <div className="alert-error" role="alert">{error}</div>}
          <fieldset disabled={guardando}>
            <div className="nutricion-grid">
              <label className="nutricion-field">Nombre del paciente
                <input required maxLength={120} value={form.nombrePaciente} onChange={(e) => set("nombrePaciente", e.target.value)} />
              </label>
              {especialistas.length > 0 && (
                <label className="nutricion-field">Directorio comunitario
                  <select value={espSelect} onChange={(e) => {
                    const v = e.target.value; setEspSelect(v);
                    const esp = especialistas.find((item) => item.id === v);
                    if (esp) set("nombreEspecialista", esp.nombre || esp.nombreCompleto || esp.especialista || "");
                  }}>
                    <option value="manual">Escribir manualmente</option>
                    {especialistas.map((e) => <option key={e.id} value={e.id}>{e.nombre || e.nombreCompleto}{e.especialidad ? ` · ${e.especialidad}` : ""}</option>)}
                  </select>
                </label>
              )}
              <label className="nutricion-field">Nutricionista / Especialista
                <input required maxLength={120} placeholder="Ej: Dra. Sofía Valverde" value={form.nombreEspecialista}
                  onChange={(e) => { setEspSelect("manual"); set("nombreEspecialista", e.target.value); }} />
              </label>
              <label className="nutricion-field">Fecha <input type="date" required value={form.fechaCita} onChange={(e) => set("fechaCita", e.target.value)} /></label>
              <label className="nutricion-field">Hora <input type="time" required value={form.horaCita} onChange={(e) => set("horaCita", e.target.value)} /></label>
              <label className="nutricion-field">Prioridad
                <select value={form.prioridad} onChange={(e) => set("prioridad", e.target.value)}>
                  {PRIORIDADES_CITA.map((p) => <option key={p}>{p}</option>)}
                </select>
              </label>
              {esEdicion && (
                <label className="nutricion-field">Estado
                  <select value={form.estado} onChange={(e) => set("estado", e.target.value)}>
                    {!ESTADOS_CITA.includes(form.estado) && form.estado && <option value={form.estado}>{form.estado}</option>}
                    {ESTADOS_CITA.map((est) => <option key={est}>{est}</option>)}
                  </select>
                </label>
              )}
            </div>

            <label className="nutricion-field">Motivo de la consulta
              <textarea rows={3} required maxLength={600} value={form.motivo} onChange={(e) => set("motivo", e.target.value)} />
            </label>

            <div className="nutricion-section">
              <h3>Antropometría y cálculo automático de IMC</h3>
              <div className="nutricion-grid">
                <label className="nutricion-field">Peso (kg)
                  <input type="number" min="20" max="350" step="0.1" placeholder="Ej: 68.5" value={form.peso} onChange={(e) => set("peso", e.target.value)} />
                </label>
                <label className="nutricion-field">Estatura (m)
                  <input type="number" min="0.50" max="2.50" step="0.01" placeholder="Ej: 1.70" value={form.estatura} onChange={(e) => set("estatura", e.target.value)} />
                </label>
              </div>
              <div className="nutricion-imc-box" aria-live="polite">
                <span><Scale size={16} aria-hidden="true" /> IMC calculado: <strong>{imc ? `${imc.imc} kg/m²` : "Ingresa peso y estatura"}</strong></span>
                {imc && <span className={`nutricion-badge is-${imc.nivel}`}>{imc.categoria}</span>}
              </div>
            </div>

            <div className="nutricion-section">
              <h3>Fotografía de platillo diario o progreso físico</h3>
              <div className="nutricion-grid">
                <label className="nutricion-field">Tipo de registro
                  <select value={form.tipoFoto} onChange={(e) => set("tipoFoto", e.target.value)}>
                    {TIPOS_FOTO_NUTRICION.map((t) => <option key={t}>{t}</option>)}
                  </select>
                </label>
                <label className="nutricion-field">Imagen (bucket nutricion)
                  <input type="file" accept="image/*" onChange={cambiarArchivo} />
                </label>
              </div>
              {previewUrl && (
                <div className="nutricion-photo-preview">
                  <img src={previewUrl} alt={`Vista previa de ${form.tipoFoto}`} />
                  <div>
                    <p><strong>{archivoFoto ? archivoFoto.name : "Fotografía guardada"}</strong></p>
                    <button type="button" className="nutricion-btn-sm is-danger" onClick={() => {
                      if (previewUrl.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
                      setArchivoFoto(null); setPreviewUrl(""); set("fotoURL", "");
                    }}>Quitar foto</button>
                  </div>
                </div>
              )}
            </div>

            <div className="nutricion-section">
              <h3>Ubicación de la clínica</h3>
              <div className="nutricion-grid">
                <label className="nutricion-field">Clínica sugerida
                  <select value={clinicaPreset} onChange={(e) => {
                    const id = e.target.value; setClinicaPreset(id);
                    const c = CLINICAS_SUGERIDAS.find((item) => item.id === id);
                    if (c) setForm((f) => ({ ...f, clinica: c.nombre, direccionClinica: c.direccion, latitud: String(c.lat), longitud: String(c.lng) }));
                  }}>
                    {CLINICAS_SUGERIDAS.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                    <option value="personalizada">Personalizada</option>
                  </select>
                </label>
                <label className="nutricion-field">Clínica
                  <input required maxLength={140} value={form.clinica} onChange={(e) => { setClinicaPreset("personalizada"); set("clinica", e.target.value); }} />
                </label>
                <label className="nutricion-field">Dirección
                  <input maxLength={200} value={form.direccionClinica} onChange={(e) => set("direccionClinica", e.target.value)} />
                </label>
                <label className="nutricion-field">Latitud
                  <input type="number" step="0.0001" value={form.latitud} onChange={(e) => { setClinicaPreset("personalizada"); set("latitud", e.target.value); }} />
                </label>
                <label className="nutricion-field">Longitud
                  <input type="number" step="0.0001" value={form.longitud} onChange={(e) => { setClinicaPreset("personalizada"); set("longitud", e.target.value); }} />
                </label>
              </div>
              {mapa.embed && (
                <>
                  <iframe title="Mapa de ubicación de la clínica" src={mapa.embed} className="nutricion-map" loading="lazy" />
                  <div className="nutricion-card-head">
                    <span className="text-muted"><MapPin size={15} aria-hidden="true" /> {form.clinica}</span>
                    <a href={mapa.externo} target="_blank" rel="noreferrer" className="nutricion-btn-sm">
                      Abrir mapa ampliado <ExternalLink size={14} aria-hidden="true" />
                    </a>
                  </div>
                </>
              )}
            </div>

            <div className="nutricion-actions">
              <button type="submit" className="btn-primary">{guardando ? "Guardando…" : esEdicion ? "Guardar cambios" : "Agendar cita"}</button>
              <Link to={basePath} className="btn-secondary">Cancelar</Link>
            </div>
          </fieldset>
        </form>
      )}

      <ConfirmDialog
        open={Boolean(avisoCancelacion)} danger confirmDisabled={guardando}
        title="Alerta de cancelación tardía (< 24 h)"
        description={avisoCancelacion ? `Atención: ${avisoCancelacion.texto} (menos de 24 h de anticipación). ¿Confirmas guardarla como Cancelada?` : undefined}
        confirmLabel={guardando ? "Guardando…" : "Sí, cancelar cita"} cancelLabel="Volver a editar"
        onConfirm={() => { setAvisoCancelacion(null); ejecutarGuardado(); }}
        onCancel={() => { if (!guardando) setAvisoCancelacion(null); }}
      />
    </section>
  );
}
