import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Pencil, Pill, Plus, Trash2, TriangleAlert } from "lucide-react";
import ConfirmDialog from "../../shared/components/ConfirmDialog";
import { useAuth } from "../auth/AuthContext";
import MedicamentosNav, { useMedBasePath } from "./MedicamentosNav";
import {
  PRESENTACIONES, FRECUENCIAS, eliminarMedicamento,
  esStockCritico, observarMedicamentos,
} from "./medicamentosData";
import "./medicamentos.css";

export default function MedicamentosListPage() {
  const { user } = useAuth();
  const base = useMedBasePath();

  const [medicamentos, setMedicamentos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  // consulta activa: 1 = presentación / frecuencia, 2 = estado del inventario
  const [consulta, setConsulta] = useState(1);
  const [presentacion, setPresentacion] = useState("");
  const [frecuencia, setFrecuencia] = useState("");
  const [estadoStock, setEstadoStock] = useState("");

  const [aEliminar, setAEliminar] = useState(null);
  const [eliminando, setEliminando] = useState(false);

  useEffect(() => {
    if (!user?.uid) return undefined;
    setCargando(true);
    return observarMedicamentos(
      user.uid,
      (lista) => {
        setMedicamentos(lista);
        setCargando(false);
        setError("");
      },
      () => {
        setError("No se pudieron cargar tus medicamentos.");
        setCargando(false);
      },
    );
  }, [user?.uid]);

  const criticos = medicamentos.filter(esStockCritico).length;
  const suficientes = medicamentos.length - criticos;

  // aplico el filtro según la consulta que esté activa
  let resultados = medicamentos;
  if (consulta === 1) {
    resultados = medicamentos.filter(
      (m) => (!presentacion || m.presentacion === presentacion) && (!frecuencia || m.frecuencia === frecuencia),
    );
  } else {
    resultados = medicamentos.filter((m) => {
      if (estadoStock === "critico") return esStockCritico(m);
      if (estadoStock === "suficiente") return !esStockCritico(m);
      return true;
    });
  }

  function cambiarConsulta(numero) {
    setConsulta(numero);
    // limpio los filtros para no confundir al cambiar de consulta
    setPresentacion("");
    setFrecuencia("");
    setEstadoStock("");
  }

  async function confirmarEliminar() {
    if (!aEliminar) return;
    setEliminando(true);
    try {
      await eliminarMedicamento(aEliminar.id);
      setAviso(`Se eliminó "${aEliminar.nombre}" del botiquín.`);
    } catch {
      setError("No se pudo eliminar el medicamento.");
    } finally {
      setEliminando(false);
      setAEliminar(null);
    }
  }

  return (
    <section className="page-container nutricion-page">
      <header className="nutricion-header">
        <div>
          <h1>Mi botiquín</h1>
          <p>Controla tus medicamentos, su inventario y los que necesitas reabastecer.</p>
        </div>
        <Link to={`${base}/nuevo`} className="btn-primary">
          <Plus size={18} aria-hidden="true" /> Agregar medicamento
        </Link>
      </header>
      <MedicamentosNav />

      <section className="nutricion-kpis" aria-label="Resumen del botiquín">
        <article className="placeholder-card nutricion-kpi">
          <span>Medicamentos</span>
          <strong>{cargando ? "…" : medicamentos.length}</strong>
          <small>En tu botiquín</small>
        </article>
        <article className="placeholder-card nutricion-kpi">
          <span>Stock suficiente</span>
          <strong>{cargando ? "…" : suficientes}</strong>
          <small>5 o más unidades</small>
        </article>
        <article className="placeholder-card nutricion-kpi">
          <span>Stock crítico</span>
          <strong className={criticos > 0 ? "med-numero-alerta" : ""}>{cargando ? "…" : criticos}</strong>
          <small>Menos de 5 unidades</small>
        </article>
      </section>

      {!cargando && criticos > 0 && (
        <div className="med-banner-alerta" role="alert">
          <TriangleAlert size={18} aria-hidden="true" />
          Tienes {criticos} {criticos === 1 ? "medicamento" : "medicamentos"} con stock crítico, hay que reabastecer.
        </div>
      )}

      {aviso && <div className="alert-success" role="status">{aviso}</div>}
      {error && <div className="alert-error" role="alert">{error}</div>}

      <section className="placeholder-card nutricion-section">
        <div className="med-tabs">
          <button
            type="button"
            className={`nutricion-btn-sm${consulta === 1 ? " is-active-filter" : ""}`}
            onClick={() => cambiarConsulta(1)}
          >
            Consulta 1: presentación y frecuencia
          </button>
          <button
            type="button"
            className={`nutricion-btn-sm${consulta === 2 ? " is-active-filter" : ""}`}
            onClick={() => cambiarConsulta(2)}
          >
            Consulta 2: estado del inventario
          </button>
        </div>

        {consulta === 1 ? (
          <div className="nutricion-grid">
            <label className="nutricion-field">Presentación
              <select value={presentacion} onChange={(e) => setPresentacion(e.target.value)}>
                <option value="">Todas</option>
                {PRESENTACIONES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
            <label className="nutricion-field">Frecuencia
              <select value={frecuencia} onChange={(e) => setFrecuencia(e.target.value)}>
                <option value="">Todas</option>
                {FRECUENCIAS.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </label>
          </div>
        ) : (
          <div className="nutricion-grid">
            <label className="nutricion-field">Estado del inventario
              <select value={estadoStock} onChange={(e) => setEstadoStock(e.target.value)}>
                <option value="">Todos</option>
                <option value="suficiente">Stock Suficiente</option>
                <option value="critico">Stock Crítico</option>
              </select>
            </label>
          </div>
        )}

        <p className="text-muted">
          {resultados.length} {resultados.length === 1 ? "resultado" : "resultados"}
        </p>

        {cargando && <p role="status">Cargando medicamentos…</p>}

        {!cargando && resultados.length === 0 && (
          <div className="nutricion-empty">
            {medicamentos.length === 0
              ? "Todavía no has registrado medicamentos."
              : "Ningún medicamento coincide con el filtro."}
          </div>
        )}

        <div className="nutricion-citas-grid">
          {resultados.map((med) => {
            const critico = esStockCritico(med);
            return (
              <article className="placeholder-card nutricion-cita-card" key={med.id}>
                <div className="nutricion-cita-top">
                  <div>
                    <h3>{med.nombre}</h3>
                    <small className="text-muted">{med.presentacion} · {med.dosis}</small>
                  </div>
                  <span className={`nutricion-badge ${critico ? "is-high" : "is-ok"}`}>
                    {critico ? "Stock Crítico" : "Stock Suficiente"}
                  </span>
                </div>

                {med.fotoURL ? (
                  <img src={med.fotoURL} alt={`Foto de ${med.nombre}`} className="nutricion-thumb" />
                ) : (
                  <div className="med-sin-foto"><Pill size={28} aria-hidden="true" /></div>
                )}

                <div className="nutricion-cita-meta">
                  <p><strong>Frecuencia:</strong> {med.frecuencia || "—"}</p>
                  <p><strong>Horarios:</strong> {med.horarios || "—"}</p>
                  <p><strong>Disponible:</strong> {med.cantidadDisponible} unidades</p>
                </div>

                <div className="nutricion-actions">
                  <Link to={`${base}/editar/${med.id}`} className="nutricion-btn-sm">
                    <Pencil size={14} aria-hidden="true" /> Editar
                  </Link>
                  <button type="button" className="nutricion-btn-sm is-danger" onClick={() => setAEliminar(med)}>
                    <Trash2 size={14} aria-hidden="true" /> Eliminar
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(aEliminar)}
        danger
        title="Eliminar medicamento"
        description={aEliminar ? `¿Seguro que quieres eliminar "${aEliminar.nombre}" de tu botiquín?` : ""}
        confirmLabel={eliminando ? "Eliminando…" : "Eliminar"}
        cancelLabel="Conservar"
        confirmDisabled={eliminando}
        onConfirm={confirmarEliminar}
        onCancel={() => { if (!eliminando) setAEliminar(null); }}
      />
    </section>
  );
}