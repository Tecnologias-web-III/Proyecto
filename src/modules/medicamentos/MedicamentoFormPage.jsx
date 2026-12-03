import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Save } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { subirImagen } from "../../shared/utils/storageHelper";
import MedicamentosNav, { useMedBasePath } from "./MedicamentosNav";
import {
  PRESENTACIONES, FRECUENCIAS, STOCK_MINIMO,
  guardarMedicamento, obtenerMedicamento,
} from "./medicamentosData";
import "./medicamentos.css";

const formVacio = {
  nombre: "",
  dosis: "",
  presentacion: PRESENTACIONES[0],
  frecuencia: FRECUENCIAS[2],
  horarios: "",
  cantidadDisponible: "",
  fotoURL: "",
};

export default function MedicamentoFormPage() {
  const { user } = useAuth();
  const { medId } = useParams();
  const navigate = useNavigate();
  const base = useMedBasePath();

  const [form, setForm] = useState(formVacio);
  const [archivo, setArchivo] = useState(null);
  const [preview, setPreview] = useState("");
  const [cargando, setCargando] = useState(Boolean(medId));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!medId) return;
    obtenerMedicamento(medId)
      .then((med) => {
        if (!med || med.userId !== user.uid) {
          setError("No se encontró el medicamento.");
          return;
        }
        setForm({
          nombre: med.nombre || "",
          dosis: med.dosis || "",
          presentacion: med.presentacion || PRESENTACIONES[0],
          frecuencia: med.frecuencia || FRECUENCIAS[2],
          horarios: med.horarios || "",
          cantidadDisponible: String(med.cantidadDisponible ?? ""),
          fotoURL: med.fotoURL || "",
        });
        setPreview(med.fotoURL || "");
      })
      .catch(() => setError("No se pudo cargar el medicamento."))
      .finally(() => setCargando(false));
  }, [medId, user.uid]);

  function cambiar(e) {
    setForm({ ...form, [e.target.name]: e.target.value });
  }

  function elegirFoto(e) {
    const file = e.target.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("El archivo tiene que ser una imagen.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("La imagen no puede pesar más de 5 MB.");
      return;
    }
    setError("");
    setArchivo(file);
    setPreview(URL.createObjectURL(file));
  }

  async function enviar(e) {
    e.preventDefault();
    setError("");

    if (!form.nombre.trim() || !form.dosis.trim()) {
      setError("El nombre y la dosis son obligatorios.");
      return;
    }
    const cantidad = Number(form.cantidadDisponible);
    if (form.cantidadDisponible === "" || !Number.isInteger(cantidad) || cantidad < 0) {
      setError("La cantidad disponible tiene que ser un número entero de 0 en adelante.");
      return;
    }

    setGuardando(true);
    try {
      let fotoURL = form.fotoURL;
      if (archivo) {
        fotoURL = await subirImagen(archivo, "medicamentos");
      }
      await guardarMedicamento(user.uid, { ...form, fotoURL }, medId);
      navigate(base);
    } catch (err) {
      setError(err.message || "No se pudo guardar el medicamento.");
      setGuardando(false);
    }
  }

  const cantidadNum = Number(form.cantidadDisponible);
  const mostrarAvisoStock = form.cantidadDisponible !== "" && cantidadNum < STOCK_MINIMO;

  return (
    <section className="page-container nutricion-page">
      <header className="nutricion-header">
        <div>
          <h1>{medId ? "Editar medicamento" : "Agregar medicamento"}</h1>
          <p>Registra los datos del medicamento y su foto para tenerlo identificado.</p>
        </div>
        <Link to={base} className="btn-secondary">
          <ArrowLeft size={16} aria-hidden="true" /> Volver
        </Link>
      </header>
      <MedicamentosNav />

      {cargando ? (
        <p role="status">Cargando…</p>
      ) : (
        <form className="placeholder-card nutricion-section" onSubmit={enviar}>
          {error && <div className="alert-error" role="alert">{error}</div>}

          <div className="nutricion-grid">
            <label className="nutricion-field">Nombre
              <input name="nombre" value={form.nombre} onChange={cambiar} maxLength={80} placeholder="Ej. Acetaminofén" required />
            </label>
            <label className="nutricion-field">Dosis
              <input name="dosis" value={form.dosis} onChange={cambiar} maxLength={40} placeholder="Ej. 500 mg" required />
            </label>
            <label className="nutricion-field">Presentación
              <select name="presentacion" value={form.presentacion} onChange={cambiar}>
                {PRESENTACIONES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
            <label className="nutricion-field">Frecuencia
              <select name="frecuencia" value={form.frecuencia} onChange={cambiar}>
                {FRECUENCIAS.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </label>
            <label className="nutricion-field">Horarios
              <input name="horarios" value={form.horarios} onChange={cambiar} maxLength={80} placeholder="Ej. 8:00 am, 4:00 pm, 12:00 am" />
            </label>
            <label className="nutricion-field">Cantidad disponible
              <input name="cantidadDisponible" type="number" min="0" step="1" value={form.cantidadDisponible} onChange={cambiar} required />
            </label>
          </div>

          {mostrarAvisoStock && (
            <div className="med-banner-alerta" role="status">
              Con menos de {STOCK_MINIMO} unidades se va a marcar como Stock Crítico.
            </div>
          )}

          <label className="nutricion-field">Foto del medicamento
            <input type="file" accept="image/*" onChange={elegirFoto} />
          </label>
          {preview && (
            <div className="nutricion-photo-preview">
              <img src={preview} alt="Vista previa del medicamento" />
              <p>{archivo ? archivo.name : "Fotografía guardada"}</p>
            </div>
          )}

          <div className="nutricion-actions">
            <button type="submit" className="btn-primary" disabled={guardando}>
              <Save size={16} aria-hidden="true" />
              {guardando ? "Guardando…" : medId ? "Guardar cambios" : "Agregar medicamento"}
            </button>
            <Link to={base} className="btn-secondary">Cancelar</Link>
          </div>
        </form>
      )}
    </section>
  );
}