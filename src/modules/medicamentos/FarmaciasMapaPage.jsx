import { useEffect, useState } from "react";
import { ExternalLink, MapPin, Pencil, Phone, Plus, Trash2 } from "lucide-react";
import ConfirmDialog from "../../shared/components/ConfirmDialog";
import { useAuth } from "../auth/AuthContext";
import MedicamentosNav from "./MedicamentosNav";
import {
  eliminarFarmacia, guardarFarmacia, observarFarmacias, urlMapa,
} from "./medicamentosData";
import "./medicamentos.css";

const formVacio = {
  nombre: "",
  direccion: "",
  telefono: "",
  horario: "",
  latitud: "9.9763",
  longitud: "-84.8384",
};

export default function FarmaciasMapaPage() {
  const { user } = useAuth();
  const [farmacias, setFarmacias] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  const [form, setForm] = useState(formVacio);
  const [editandoId, setEditandoId] = useState(null);
  const [mostrarForm, setMostrarForm] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const [seleccionada, setSeleccionada] = useState(null);
  const [aEliminar, setAEliminar] = useState(null);

  useEffect(() => {
    return observarFarmacias(
      (lista) => {
        setFarmacias(lista);
        setCargando(false);
      },
      () => {
        setError("No se pudo cargar el directorio de farmacias.");
        setCargando(false);
      },
    );
  }, []);

  const mostrada = seleccionada
    ? farmacias.find((f) => f.id === seleccionada)
    : farmacias.find((f) => f.latitud != null && f.longitud != null);
  const mapa = mostrada ? urlMapa(mostrada.latitud, mostrada.longitud) : { embed: "", externo: "" };

  function cambiar(e) {
    setForm({ ...form, [e.target.name]: e.target.value });
  }

  function nueva() {
    setForm(formVacio);
    setEditandoId(null);
    setMostrarForm(true);
    setError("");
  }

  function editar(f) {
    setForm({
      nombre: f.nombre || "",
      direccion: f.direccion || "",
      telefono: f.telefono || "",
      horario: f.horario || "",
      latitud: f.latitud != null ? String(f.latitud) : "",
      longitud: f.longitud != null ? String(f.longitud) : "",
    });
    setEditandoId(f.id);
    setMostrarForm(true);
    setError("");
  }

  async function enviar(e) {
    e.preventDefault();
    setError("");
    setAviso("");

    const lat = Number(form.latitud);
    const lng = Number(form.longitud);
    if (form.latitud === "" || form.longitud === "" || Number.isNaN(lat) || Number.isNaN(lng)) {
      setError("Escribe la latitud y la longitud de la farmacia.");
      return;
    }
   
    if (lat < 8 || lat > 11.3 || lng < -86 || lng > -82.5) {
      setError("Las coordenadas están fuera de Costa Rica.");
      return;
    }

    setGuardando(true);
    try {
      await guardarFarmacia(user.uid, form, editandoId);
      setAviso(editandoId ? "Farmacia actualizada." : "Farmacia agregada.");
      setMostrarForm(false);
      setEditandoId(null);
      setForm(formVacio);
    } catch {
      setError("No se pudo guardar la farmacia.");
    } finally {
      setGuardando(false);
    }
  }

  async function confirmarEliminar() {
    try {
      await eliminarFarmacia(aEliminar.id);
      setAviso("Farmacia eliminada.");
      if (seleccionada === aEliminar.id) setSeleccionada(null);
    } catch {
      setError("No se pudo eliminar la farmacia.");
    }
    setAEliminar(null);
  }

  return (
    <section className="page-container nutricion-page">
      <header className="nutricion-header">
        <div>
          <h1>Farmacias cercanas</h1>
          <p>Directorio de farmacias locales con horario, teléfono y ubicación en el mapa.</p>
        </div>
        <button type="button" className="btn-primary" onClick={nueva}>
          <Plus size={18} aria-hidden="true" /> Agregar farmacia
        </button>
      </header>
      <MedicamentosNav />

      {aviso && <div className="alert-success" role="status">{aviso}</div>}
      {error && <div className="alert-error" role="alert">{error}</div>}

      {mostrarForm && (
        <form className="placeholder-card nutricion-section" onSubmit={enviar}>
          <h2>{editandoId ? "Editar farmacia" : "Nueva farmacia"}</h2>
          <div className="nutricion-grid">
            <label className="nutricion-field">Nombre
              <input name="nombre" value={form.nombre} onChange={cambiar} maxLength={80} required />
            </label>
            <label className="nutricion-field">Dirección
              <input name="direccion" value={form.direccion} onChange={cambiar} maxLength={150} required />
            </label>
            <label className="nutricion-field">Teléfono
              <input name="telefono" value={form.telefono} onChange={cambiar} maxLength={15} placeholder="2222-2222" required />
            </label>
            <label className="nutricion-field">Horario
              <input name="horario" value={form.horario} onChange={cambiar} maxLength={80} placeholder="Lun a Sáb 8:00 am - 8:00 pm" required />
            </label>
            <label className="nutricion-field">Latitud
              <input name="latitud" value={form.latitud} onChange={cambiar} placeholder="9.9763" required />
            </label>
            <label className="nutricion-field">Longitud
              <input name="longitud" value={form.longitud} onChange={cambiar} placeholder="-84.8384" required />
            </label>
          </div>
          <p className="text-muted">
            Tip: en OpenStreetMap o Google Maps haz clic derecho sobre la farmacia y copia las coordenadas.
          </p>
          <div className="nutricion-actions">
            <button type="submit" className="btn-primary" disabled={guardando}>
              {guardando ? "Guardando…" : "Guardar farmacia"}
            </button>
            <button type="button" className="btn-secondary" onClick={() => setMostrarForm(false)}>Cancelar</button>
          </div>
        </form>
      )}

      <div className="med-farmacias-layout">
        <section className="placeholder-card nutricion-section">
          <h2>Directorio ({farmacias.length})</h2>
          {cargando && <p role="status">Cargando farmacias…</p>}
          {!cargando && farmacias.length === 0 && (
            <div className="nutricion-empty">Todavía no hay farmacias registradas.</div>
          )}

          <div className="med-lista-farmacias">
            {farmacias.map((f) => (
              <article
                key={f.id}
                className={`med-farmacia${mostrada?.id === f.id ? " is-selected" : ""}`}
              >
                <h3>{f.nombre}</h3>
                <p>{f.direccion}</p>
                <p><strong>Horario:</strong> {f.horario || "—"}</p>
                <p><Phone size={14} aria-hidden="true" /> {f.telefono || "—"}</p>
                <div className="nutricion-actions">
                  <button type="button" className="nutricion-btn-sm" onClick={() => setSeleccionada(f.id)}>
                    <MapPin size={14} aria-hidden="true" /> Ver en el mapa
                  </button>
                  {/* solo quien registró la farmacia puede editarla o borrarla */}
                  {f.userId === user.uid && (
                    <>
                      <button type="button" className="nutricion-btn-sm" onClick={() => editar(f)}>
                        <Pencil size={14} aria-hidden="true" /> Editar
                      </button>
                      <button type="button" className="nutricion-btn-sm is-danger" onClick={() => setAEliminar(f)}>
                        <Trash2 size={14} aria-hidden="true" /> Eliminar
                      </button>
                    </>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="placeholder-card nutricion-section">
          <h2>Mapa</h2>
          {mapa.embed ? (
            <>
              <p className="text-muted">{mostrada.nombre}</p>
              <iframe title={`Mapa de ${mostrada.nombre}`} src={mapa.embed} className="nutricion-map" loading="lazy" />
              <a href={mapa.externo} target="_blank" rel="noreferrer" className="nutricion-btn-sm">
                Abrir mapa completo <ExternalLink size={14} aria-hidden="true" />
              </a>
            </>
          ) : (
            <div className="nutricion-empty">Agrega una farmacia con coordenadas para verla en el mapa.</div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(aEliminar)}
        danger
        title="Eliminar farmacia"
        description={aEliminar ? `¿Eliminar "${aEliminar.nombre}" del directorio?` : ""}
        confirmLabel="Eliminar"
        cancelLabel="Conservar"
        onConfirm={confirmarEliminar}
        onCancel={() => setAEliminar(null)}
      />
    </section>
  );
} 