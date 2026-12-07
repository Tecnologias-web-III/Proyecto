import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Save } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { subirImagen } from "../../shared/utils/storageHelper";
import MedicamentosNav, { useMedBasePath } from "./MedicamentosNav";
import {
  PRESENTACIONES, FRECUENCIAS, STOCK_MINIMO, UNIDADES_DISPENSACION,
  guardarMedicamento, obtenerMedicamento, observarDependientes,
} from "./medicamentosData";
import "./medicamentos.css";

const formVacio = {
  nombre: "",
  dosis: "",
  presentacion: PRESENTACIONES[0], 
  frecuencia: FRECUENCIAS[2],
  horarios: "",
  indicaciones: "",
  duracion: "",
  cantidadDisponible: "",
  unidadDispensacion: "unidades",
  cantidadPorToma: "1",
  fechaVencimiento: "",
  renovacionesPermitidas: "0",
  fotoURL: "",
};

export default function MedicamentoFormPage() {
  const { user, userData } = useAuth();
  const { medId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const base = useMedBasePath();
  const propietarioSolicitado = searchParams.get("propietario") || user?.uid || "";
  const solicitudAdultoMayor = Boolean(user?.uid && propietarioSolicitado !== user.uid);

  const [form, setForm] = useState(formVacio);
  const [dependientes, setDependientes] = useState([]);
  const [dependientesCargados, setDependientesCargados] = useState(!solicitudAdultoMayor);
  const [archivo, setArchivo] = useState(null);
  const [preview, setPreview] = useState("");
  const [cargando, setCargando] = useState(Boolean(medId));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  const propietarioId = solicitudAdultoMayor ? propietarioSolicitado : user?.uid || "";
  const tipoPropietario = propietarioId && propietarioId !== user?.uid ? "adulto_mayor" : "personal";
  const propietarioNombre = solicitudAdultoMayor ? searchParams.get("nombre") || "" : "";

  useEffect(() => {
    if (!user?.uid || !solicitudAdultoMayor) {
      setDependientes([]);
      setDependientesCargados(true);
      return undefined;
    }
    setDependientesCargados(false);
    return observarDependientes(user.uid, (lista) => {
      setDependientes(lista);
      setDependientesCargados(true);
    }, () => {
      setError("No se pudo validar la persona a cargo.");
      setDependientesCargados(true);
    });
  }, [solicitudAdultoMayor, user?.uid]);

  useEffect(() => {
    if (!medId) return;
    if (!user?.uid) {
      setCargando(true);
      return undefined;
    }
    if (!dependientesCargados && solicitudAdultoMayor) {
      setCargando(true);
      return undefined;
    }
    if (solicitudAdultoMayor && !dependientes.some((dependiente) => dependiente.id === propietarioId)) {
      setCargando(false);
      setError("No tienes permiso para gestionar a esta persona dependiente.");
      return undefined;
    }
    setCargando(true);
    obtenerMedicamento(medId)
      .then((med) => {
        if (!med || med.userId !== user.uid || med.origen === "institucional"
          || (med.propietarioId || med.userId) !== propietarioId) {
          setError("No se encontró el medicamento.");
          return;
        }
        setForm({
          nombre: med.nombre || "",
          dosis: med.dosis || "",
          presentacion: med.presentacion || PRESENTACIONES[0],
          frecuencia: med.frecuencia || FRECUENCIAS[2],
          horarios: med.horarios || "",
          indicaciones: med.indicaciones || "",
          duracion: med.duracion || "",
          cantidadDisponible: String(med.cantidadDisponible ?? ""),
          unidadDispensacion: med.unidadDispensacion || "unidades",
          cantidadPorToma: String(med.cantidadPorToma ?? "1"),
          fechaVencimiento: med.fechaVencimiento || "",
          renovacionesPermitidas: String(med.renovacionesPermitidas ?? "0"),
          fotoURL: med.fotoURL || "",
        });
        setPreview(med.fotoURL || "");
      })
      .catch(() => setError("No se pudo cargar el medicamento."))
      .finally(() => setCargando(false));
  }, [dependientes, dependientesCargados, medId, propietarioId, solicitudAdultoMayor, user?.uid]);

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
    if (propietarioId !== user.uid && !dependientes.some((dependiente) => dependiente.id === propietarioId)) {
      setError("No tienes permiso para gestionar a esta persona dependiente.");
      return;
    }

    if (!form.nombre.trim() || !form.dosis.trim()) {
      setError("El nombre y la dosis son obligatorios.");
      return;
    }
    const cantidad = Number(form.cantidadDisponible);
    const cantidadToma = Number(form.cantidadPorToma);
    if (form.cantidadDisponible === "" || !Number.isFinite(cantidad) || cantidad < 0
      || !Number.isFinite(cantidadToma) || cantidadToma <= 0) {
      setError("La cantidad disponible y la cantidad por toma deben ser válidas.");
      return;
    }

    setGuardando(true);
    try {
      let fotoURL = form.fotoURL;
      if (archivo) {
        fotoURL = await subirImagen(archivo, "medicamentos");
      }
      const dependiente = dependientes.find((item) => item.id === propietarioId);
      await guardarMedicamento(user.uid, { ...form, fotoURL }, medId, {
        id: propietarioId,
        nombre: propietarioId === user.uid ? "" : dependiente?.nombreCompleto || propietarioNombre,
        tipo: propietarioId === user.uid ? "personal" : "adulto_mayor",
        cuidadorUid: user.uid,
        cuidadorNombre: propietarioId === user.uid ? "" : userData?.nombre || user?.displayName || "",
        cuidadorCorreo: propietarioId === user.uid ? "" : userData?.correo || user?.email || "",
      });
      navigate(`${base}?propietario=${encodeURIComponent(propietarioId)}&tipo=${tipoPropietario}&nombre=${encodeURIComponent(propietarioNombre)}`);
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

      {!user?.uid || cargando || !dependientesCargados ? (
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
            <label className="nutricion-field">Unidad de dispensación
              <select name="unidadDispensacion" value={form.unidadDispensacion} onChange={cambiar} required>
                {UNIDADES_DISPENSACION.map((unidad) => <option key={unidad} value={unidad}>{unidad}</option>)}
              </select>
            </label>
            <label className="nutricion-field">Cantidad por toma
              <input name="cantidadPorToma" type="number" min="0.001" step="0.001" value={form.cantidadPorToma} onChange={cambiar} required />
            </label>
            <label className="nutricion-field">Fecha de vencimiento
              <input name="fechaVencimiento" type="date" value={form.fechaVencimiento} onChange={cambiar} required />
            </label>
            <label className="nutricion-field">Frecuencia
              <select name="frecuencia" value={form.frecuencia} onChange={cambiar}>
                {FRECUENCIAS.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </label>
            <label className="nutricion-field">Duración
              <input name="duracion" value={form.duracion} onChange={cambiar} maxLength={80} placeholder="Ej. 7 días" />
            </label>
            <label className="nutricion-field">Renovaciones autorizadas
              <input name="renovacionesPermitidas" type="number" min="0" step="1" value={form.renovacionesPermitidas} onChange={cambiar} required />
            </label>
            <label className="nutricion-field">Horarios
              <input name="horarios" value={form.horarios} onChange={cambiar} maxLength={80} placeholder="Ej. 8:00 am, 4:00 pm, 12:00 am" />
            </label>
            <label className="nutricion-field">Indicaciones
              <textarea name="indicaciones" rows={3} value={form.indicaciones} onChange={cambiar} maxLength={500} />
            </label>
            <label className="nutricion-field">Cantidad disponible
              <input name="cantidadDisponible" type="number" min="0" step="0.001" value={form.cantidadDisponible} onChange={cambiar} required />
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