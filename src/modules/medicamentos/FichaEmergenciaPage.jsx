import { useEffect, useState } from "react";
import { HeartPulse, Phone, Save } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import MedicamentosNav from "./MedicamentosNav";
import { TIPOS_SANGRE, guardarFicha, observarFicha } from "./medicamentosData";
import "./medicamentos.css";

const fichaVacia = {
  tipoSangre: "",
  alergias: "",
  condiciones: "",
  contactoNombre: "",
  contactoTelefono: "",
  contactoParentesco: "",
};

export default function FichaEmergenciaPage() {
  const { user, userData } = useAuth();
  const [form, setForm] = useState(fichaVacia);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user?.uid) return undefined;
    return observarFicha(
      user.uid,
      (ficha) => {
        if (ficha) {
          setForm({
            tipoSangre: ficha.tipoSangre || "",
            alergias: ficha.alergias || "",
            condiciones: ficha.condiciones || "",
            contactoNombre: ficha.contactoNombre || "",
            contactoTelefono: ficha.contactoTelefono || "",
            contactoParentesco: ficha.contactoParentesco || "",
          });
        }
        setCargando(false);
      },
      () => {
        setError("No se pudo cargar la ficha de emergencia.");
        setCargando(false);
      },
    );
  }, [user?.uid]);

  function cambiar(e) {
    setForm({ ...form, [e.target.name]: e.target.value });
  }

  async function enviar(e) {
    e.preventDefault();
    setError("");
    setAviso("");

    if (!form.tipoSangre) {
      setError("Selecciona tu tipo de sangre.");
      return;
    }
    if (form.contactoTelefono && !/^[0-9+\-\s]{8,15}$/.test(form.contactoTelefono.trim())) {
      setError("El teléfono de emergencia no tiene un formato válido.");
      return;
    }

    setGuardando(true);
    try {
      await guardarFicha(user.uid, form);
      setAviso("Ficha de emergencia guardada.");
    } catch {
      setError("No se pudo guardar la ficha.");
    } finally {
      setGuardando(false);
    }
  }

  const nombrePaciente = userData?.nombre || user?.displayName || user?.email || "Ciudadano";

  return (
    <section className="page-container nutricion-page">
      <header className="nutricion-header">
        <div>
          <h1>Tarjeta digital de emergencia médica</h1>
          <p>Ten a la mano tus datos médicos para mostrarlos en un centro de salud o una farmacia.</p>
        </div>
      </header>
      <MedicamentosNav />

      {cargando ? (
        <p role="status">Cargando ficha…</p>
      ) : (
        <div className="med-ficha-layout">
          <form className="placeholder-card nutricion-section" onSubmit={enviar}>
            <h2>Mis datos médicos</h2>
            {error && <div className="alert-error" role="alert">{error}</div>}
            {aviso && <div className="alert-success" role="status">{aviso}</div>}

            <label className="nutricion-field">Tipo de sangre
              <select name="tipoSangre" value={form.tipoSangre} onChange={cambiar} required>
                <option value="">Seleccionar…</option>
                {TIPOS_SANGRE.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            <label className="nutricion-field">Alergias a medicamentos
              <textarea name="alergias" rows={2} maxLength={300} value={form.alergias} onChange={cambiar} placeholder="Ej. Penicilina, ibuprofeno (o ninguna)" />
            </label>
            <label className="nutricion-field">Padecimientos crónicos
              <textarea name="condiciones" rows={2} maxLength={300} value={form.condiciones} onChange={cambiar} placeholder="Ej. Hipertensión, diabetes (o ninguno)" />
            </label>
            <label className="nutricion-field">Contacto de emergencia (nombre)
              <input name="contactoNombre" value={form.contactoNombre} onChange={cambiar} maxLength={80} />
            </label>
            <label className="nutricion-field">Parentesco
              <input name="contactoParentesco" value={form.contactoParentesco} onChange={cambiar} maxLength={40} placeholder="Ej. Madre, esposo" />
            </label>
            <label className="nutricion-field">Teléfono del contacto
              <input name="contactoTelefono" value={form.contactoTelefono} onChange={cambiar} maxLength={15} placeholder="8888-8888" />
            </label>

            <button type="submit" className="btn-primary" disabled={guardando}>
              <Save size={16} aria-hidden="true" /> {guardando ? "Guardando…" : "Guardar ficha"}
            </button>
          </form>

          <article className="med-tarjeta" aria-label="Tarjeta de emergencia médica">
            <div className="med-tarjeta-top">
              <span><HeartPulse size={18} aria-hidden="true" /> EMERGENCIA MÉDICA</span>
              <small>Costa Rica Conecta</small>
            </div>
            <h2>{nombrePaciente}</h2>
            <div className="med-tarjeta-sangre">
              <small>Tipo de sangre</small>
              <strong>{form.tipoSangre || "—"}</strong>
            </div>
            <div className="med-tarjeta-dato">
              <small>Alergias a medicamentos</small>
              <p>{form.alergias || "Sin registrar"}</p>
            </div>
            <div className="med-tarjeta-dato">
              <small>Padecimientos crónicos</small>
              <p>{form.condiciones || "Sin registrar"}</p>
            </div>
            <div className="med-tarjeta-dato">
              <small>Contacto de emergencia</small>
              <p>
                {form.contactoNombre || "Sin registrar"}
                {form.contactoParentesco && ` (${form.contactoParentesco})`}
              </p>
              {form.contactoTelefono && (
                <p><Phone size={14} aria-hidden="true" /> {form.contactoTelefono}</p>
              )}
            </div>
          </article>
        </div>
      )}
    </section>
  );
}