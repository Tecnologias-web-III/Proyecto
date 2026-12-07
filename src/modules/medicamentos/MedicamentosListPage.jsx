import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Pencil, Pill, Plus, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import ConfirmDialog from "../../shared/components/ConfirmDialog";
import { useAuth } from "../auth/AuthContext";
import MedicamentosNav, { useMedBasePath } from "./MedicamentosNav";
import {
  PRESENTACIONES, FRECUENCIAS, eliminarDependiente, eliminarMedicamento, esStockCritico,
  guardarDependiente, observarDependientes, observarMedicamentos,
  registrarToma, solicitarReposicion,
} from "./medicamentosData";
import "./medicamentos.css";

const dependienteVacio = {
  nombreCompleto: "",
  cedula: "", 
  edad: "",
  parentesco: "",
  alergiasNotas: "",
};

export default function MedicamentosListPage() {
  const { user, userData } = useAuth();
  const base = useMedBasePath();
  const [medicamentos, setMedicamentos] = useState([]);
  const [dependientes, setDependientes] = useState([]);
  const [contexto, setContexto] = useState("personal");
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [mostrarDependiente, setMostrarDependiente] = useState(false);
  const [formDependiente, setFormDependiente] = useState(dependienteVacio);
  const [dependienteEditandoId, setDependienteEditandoId] = useState(null);
  const [aEliminarDependiente, setAEliminarDependiente] = useState(null);
  const [guardandoDependiente, setGuardandoDependiente] = useState(false);
  const [filtroPresentacion, setFiltroPresentacion] = useState("");
  const [filtroFrecuencia, setFiltroFrecuencia] = useState("");
  const [filtroStock, setFiltroStock] = useState("");
  const [aEliminar, setAEliminar] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [procesandoTomaId, setProcesandoTomaId] = useState(() => new Set());
  const [procesandoId, setProcesandoId] = useState(() => new Set());

  useEffect(() => {
    if (!user?.uid) {
      setContexto("personal");
      setDependientes([]);
      setMostrarDependiente(false);
      setDependienteEditandoId(null);
      setFormDependiente(dependienteVacio);
      setAEliminarDependiente(null);
      setAEliminar(null);
      return undefined;
    }
    return observarDependientes(user.uid, setDependientes, () => {
      setError("No se pudieron cargar las personas a tu cargo.");
    });
  }, [user?.uid]);

  const propietario = useMemo(() => {
    if (contexto === "personal") {
      return {
        id: user?.uid,
        nombre: userData?.nombre || user?.displayName || "Mi perfil personal",
        tipo: "personal",
        cuidadorUid: user?.uid,
      };
    }
    const dependiente = dependientes.find((item) => item.id === contexto);
    return dependiente ? {
      id: dependiente.id,
      nombre: dependiente.nombreCompleto,
      tipo: "adulto_mayor",
      cuidadorUid: user?.uid,
    } : null;
  }, [contexto, dependientes, user?.displayName, user?.uid, userData?.nombre]);
  const dependienteActivo = dependientes.find((item) => item.id === contexto);

  useEffect(() => {
    if (!user?.uid || !propietario?.id) {
      setMedicamentos([]);
      setCargando(false);
      return undefined;
    }
    setCargando(true);
    return observarMedicamentos(
      user.uid,
      (lista) => {
        setMedicamentos(lista);
        setCargando(false);
        setError("");
      },
      () => {
        setError("No se pudieron cargar los medicamentos de este botiquín.");
        setCargando(false);
      },
      propietario.id,
    );
  }, [propietario?.id, user?.uid]);

  const criticos = medicamentos.filter(esStockCritico).length;
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Costa_Rica" }).format(new Date());
  const proximosAVencer = medicamentos.filter((medicamento) => {
    if (!medicamento.fechaVencimiento || medicamento.fechaVencimiento < hoy) return false;
    const diferencia = (new Date(`${medicamento.fechaVencimiento}T00:00:00Z`).getTime()
      - new Date(`${hoy}T00:00:00Z`).getTime()) / 86_400_000;
    return diferencia <= 30;
  }).length;
  const resultados = medicamentos.filter((medicamento) => {
    if (filtroPresentacion && medicamento.presentacion !== filtroPresentacion) return false;
    if (filtroFrecuencia && medicamento.frecuencia !== filtroFrecuencia) return false;
    if (filtroStock === "critico" && !esStockCritico(medicamento)) return false;
    if (filtroStock === "suficiente" && esStockCritico(medicamento)) return false;
    return true;
  });
  const parametrosOwner = propietario
    ? `?propietario=${encodeURIComponent(propietario.id)}&tipo=${propietario.tipo}&nombre=${encodeURIComponent(propietario.nombre)}`
    : "";

  async function registrarPersona(event) {
    event.preventDefault();
    if (!user?.uid || guardandoDependiente) return;
    setGuardandoDependiente(true);
    setError("");
    try {
      const id = await guardarDependiente(user.uid, formDependiente, dependienteEditandoId);
      setDependientes((actuales) => {
        const dependiente = { ...formDependiente, id, cuidadorUid: user.uid };
        return dependienteEditandoId
          ? actuales.map((actual) => actual.id === id ? dependiente : actual)
          : [...actuales.filter((actual) => actual.id !== id), dependiente];
      });
      setFormDependiente(dependienteVacio);
      setDependienteEditandoId(null);
      setMostrarDependiente(false);
      if (!dependienteEditandoId) setContexto(id);
      setAviso(dependienteEditandoId ? "Datos del adulto mayor actualizados." : "Adulto mayor agregado a las personas a tu cargo.");
    } catch (errorGuardar) {
      setError(errorGuardar.message || "No se pudo guardar a la persona dependiente.");
    } finally {
      setGuardandoDependiente(false);
    }
  }

  async function confirmarEliminarDependiente() {
    if (!aEliminarDependiente || ocupado) return;
    setOcupado(true);
    try {
      await eliminarDependiente(aEliminarDependiente.id, user.uid);
      if (contexto === aEliminarDependiente.id) setContexto("personal");
      setAviso("Adulto mayor eliminado de las personas a tu cargo.");
      setError("");
    } catch (errorEliminar) {
      setError(errorEliminar.message || "No se pudo eliminar al adulto mayor.");
    } finally {
      setOcupado(false);
      setAEliminarDependiente(null);
    }
  }

  async function registrarAdherencia(medicamento) {
    if (procesandoTomaId.has(medicamento.id)) return;
    setProcesandoTomaId((actuales) => new Set(actuales).add(medicamento.id));
    try {
      const cantidadDisponible = await registrarToma(medicamento, user.uid, propietario.id, user.uid);
      setMedicamentos((actuales) => actuales.map((item) => item.id === medicamento.id
        ? { ...item, cantidadDisponible }
        : item));
      setAviso("Toma registrada.");
      setError("");
    } catch (errorToma) {
      setError(errorToma.message || "No se pudo registrar la toma.");
    } finally {
      setProcesandoTomaId((actuales) => {
        const siguientes = new Set(actuales);
        siguientes.delete(medicamento.id);
        return siguientes;
      });
    }
  }

  async function pedirReposicion(medicamento) {
    if (procesandoId.has(medicamento.id)) return;
    setProcesandoId((actuales) => new Set(actuales).add(medicamento.id));
    try {
      await solicitarReposicion(medicamento, user.uid, propietario.id, user.uid);
      setAviso("Solicitud enviada a Farmacia.");
      setError("");
    } catch (errorSolicitud) {
      setError(errorSolicitud.message || "No se pudo solicitar la reposición.");
    } finally {
      setProcesandoId((actuales) => {
        const siguientes = new Set(actuales);
        siguientes.delete(medicamento.id);
        return siguientes;
      });
    }
  }

  async function confirmarEliminar() {
    if (!aEliminar || !propietario || ocupado) return;
    setOcupado(true);
    try {
      await eliminarMedicamento(aEliminar.id, user.uid, propietario.id);
      setAviso(`Se eliminó "${aEliminar.nombre}" del botiquín.`);
      setError("");
    } catch (errorEliminar) {
      setError(errorEliminar.message || "No se pudo eliminar el medicamento.");
    } finally {
      setOcupado(false);
      setAEliminar(null);
    }
  }

  return (
    <section className="page-container nutricion-page med-list-page">
      <header className="nutricion-header med-list-header">
        <div>
          <h1>Mi botiquín</h1>
          <p>Consulta medicamentos personales y prescripciones institucionales de forma separada.</p>
        </div>
        <Link to={`${base}/nuevo${parametrosOwner}`} className="btn-primary">
          <Plus size={18} aria-hidden="true" /> {propietario?.tipo === "adulto_mayor" ? "Agregar medicamento" : "Agregar medicamento personal"}
        </Link>
      </header>
      <MedicamentosNav />

      {error && <div className="alert-error" role="alert">{error}</div>}
      {aviso && <div className="alert-success" role="status">{aviso}</div>}

      {user?.uid && (
        <section className="placeholder-card nutricion-section med-contexto">
          <div className="med-owner-header">
            <div className="med-owner-header-copy">
              <h2>Personas a mi cargo (Adulto Mayor)</h2>
              <span className="med-owner-label">Gestionando botiquín de</span>
            </div>
            <button type="button" className="nutricion-btn-sm med-owner-add" onClick={() => {
              setMostrarDependiente((visible) => !visible);
              setDependienteEditandoId(null);
              setFormDependiente(dependienteVacio);
            }}>
              {mostrarDependiente ? "Cancelar" : "+ Agregar adulto mayor"}
            </button>
          </div>
          <div className="med-owner-bar">
            <div className="med-owner-pills" role="group" aria-label="Seleccionar botiquín">
              <button
                type="button"
                className={`med-owner-pill${contexto === "personal" ? " is-selected" : ""}`}
                aria-pressed={contexto === "personal"}
                onClick={() => {
                  setContexto("personal");
                  setFiltroPresentacion("");
                  setFiltroFrecuencia("");
                  setFiltroStock("");
                }}
              >
                Mi perfil
              </button>
              {dependientes.map((dependiente) => (
                <button
                  type="button"
                  className={`med-owner-pill${contexto === dependiente.id ? " is-selected" : ""}`}
                  aria-pressed={contexto === dependiente.id}
                  key={dependiente.id}
                  onClick={() => {
                    setContexto(dependiente.id);
                    setFiltroPresentacion("");
                    setFiltroFrecuencia("");
                    setFiltroStock("");
                  }}
                >
                  {dependiente.nombreCompleto}
                </button>
              ))}
            </div>
          </div>
          {mostrarDependiente && (
            <form className="nutricion-grid" onSubmit={registrarPersona}>
              <label className="nutricion-field">Nombre completo
                <input value={formDependiente.nombreCompleto} maxLength={120} required onChange={(event) => setFormDependiente({ ...formDependiente, nombreCompleto: event.target.value })} />
              </label>
              <label className="nutricion-field">Cédula
                <input value={formDependiente.cedula} maxLength={30} required onChange={(event) => setFormDependiente({ ...formDependiente, cedula: event.target.value })} />
              </label>
              <label className="nutricion-field">Edad
                <input type="number" min="65" max="120" step="1" value={formDependiente.edad} required onChange={(event) => setFormDependiente({ ...formDependiente, edad: event.target.value })} />
              </label>
              <label className="nutricion-field">Parentesco
                <input value={formDependiente.parentesco} maxLength={60} required onChange={(event) => setFormDependiente({ ...formDependiente, parentesco: event.target.value })} />
              </label>
              <label className="nutricion-field">Alergias y notas
                <textarea rows={2} maxLength={500} value={formDependiente.alergiasNotas} onChange={(event) => setFormDependiente({ ...formDependiente, alergiasNotas: event.target.value })} />
              </label>
              <button type="submit" className="btn-primary" disabled={guardandoDependiente}>
                {guardandoDependiente ? "Guardando…" : dependienteEditandoId ? "Guardar cambios" : "Guardar persona"}
              </button>
            </form>
          )}
          {dependienteActivo && (
            <div className="med-dependent-summary">
              <div>
                <strong>{dependienteActivo.nombreCompleto}</strong>
                <span>{dependienteActivo.edad} años · {dependienteActivo.parentesco} · Cédula {dependienteActivo.cedula}</span>
                <span>
                  Titular responsable/cuidador: {userData?.nombre || user?.displayName || user?.email || "No registrado"}
                  {(userData?.correo || user?.email) ? ` · ${userData?.correo || user.email}` : ""}
                </span>
                <span>Alergias y notas: {dependienteActivo.alergiasNotas || "Sin alergias registradas"}</span>
              </div>
              <div className="nutricion-actions">
                <button type="button" className="nutricion-btn-sm" onClick={() => {
                  setDependienteEditandoId(dependienteActivo.id);
                  setFormDependiente({
                    nombreCompleto: dependienteActivo.nombreCompleto || "",
                    cedula: dependienteActivo.cedula || "",
                    edad: String(dependienteActivo.edad || ""),
                    parentesco: dependienteActivo.parentesco || "",
                    alergiasNotas: dependienteActivo.alergiasNotas || "",
                  });
                  setMostrarDependiente(true);
                }}>Editar</button>
                <button type="button" className="nutricion-btn-sm is-danger" onClick={() => setAEliminarDependiente(dependienteActivo)}>Eliminar</button>
              </div>
            </div>
          )}
        </section>
      )}

      <section className="nutricion-kpis" aria-label="Resumen del botiquín">
        <article className="placeholder-card nutricion-kpi"><span>Medicamentos</span><strong>{cargando ? "…" : medicamentos.length}</strong><small>En este botiquín</small></article>
        <article className="placeholder-card nutricion-kpi"><span>Stock crítico</span><strong>{cargando ? "…" : criticos}</strong><small>Menos de 5 unidades</small></article>
        <article className="placeholder-card nutricion-kpi"><span>Próximos a vencer</span><strong>{cargando ? "…" : proximosAVencer}</strong><small>En los próximos 30 días</small></article>
      </section>

      {!cargando && criticos > 0 && (
        <div className="med-banner-alerta" role="alert">
          <span>
            <TriangleAlert size={18} aria-hidden="true" />
            {criticos} {criticos === 1 ? "medicamento requiere" : "medicamentos requieren"} reposición.
          </span>
        </div>
      )}

      <section className="placeholder-card nutricion-section">
        <div className="nutricion-grid">
          <label className="nutricion-field">Presentación
            <select value={filtroPresentacion} onChange={(event) => setFiltroPresentacion(event.target.value)}>
              <option value="">Todas</option>
              {PRESENTACIONES.map((presentacion) => <option key={presentacion}>{presentacion}</option>)}
            </select>
          </label>
          <label className="nutricion-field">Frecuencia
            <select value={filtroFrecuencia} onChange={(event) => setFiltroFrecuencia(event.target.value)}>
              <option value="">Todas</option>
              {FRECUENCIAS.map((frecuencia) => <option key={frecuencia}>{frecuencia}</option>)}
            </select>
          </label>
          <label className="nutricion-field">Stock
            <select value={filtroStock} onChange={(event) => setFiltroStock(event.target.value)}>
              <option value="">Todos</option>
              <option value="suficiente">Suficiente</option>
              <option value="critico">Crítico</option>
            </select>
          </label>
        </div>
        {cargando && <p role="status">Cargando medicamentos…</p>}
        {!cargando && resultados.length === 0 && (
          <div className="nutricion-empty">No hay medicamentos registrados para este perfil.</div>
        )}
        <div className="nutricion-citas-grid">
          {resultados.map((medicamento) => {
            const institucional = medicamento.origen === "institucional";
            const critico = esStockCritico(medicamento);
            const vencido = Boolean(medicamento.fechaVencimiento && medicamento.fechaVencimiento < hoy);
            return (
              <article className="placeholder-card nutricion-cita-card" key={medicamento.id}>
                <div className="nutricion-cita-top">
                  <div>
                    <h3>{medicamento.nombre || medicamento.nombreMedicamento}</h3>
                    <small className="text-muted">{medicamento.presentacion} · {medicamento.dosis}</small>
                  </div>
                  <span className={`med-origen ${institucional ? "is-institucional" : "is-personal"}`}>
                    {institucional ? "Prescrito por Centro de Salud / Farmacia" : "Medicamento personal"}
                  </span>
                </div>
                <div className="nutricion-cita-meta">
                  <p><strong>Frecuencia:</strong> {medicamento.frecuencia || "—"}</p>
                  {medicamento.duracion && <p><strong>Duración:</strong> {medicamento.duracion}</p>}
                  <p><strong>Indicaciones:</strong> {medicamento.indicaciones || "—"}</p>
                  <p><strong>Dosis por toma:</strong> {medicamento.cantidadPorToma ?? 1} {medicamento.unidadDispensacion || "unidades"}</p>
                  <p><strong>Disponible:</strong> {medicamento.cantidadDisponible ?? 0} {medicamento.unidadDispensacion || "unidades"} · {critico ? "Stock crítico" : "Stock suficiente"}</p>
                  <p><strong>Vencimiento:</strong> {medicamento.fechaVencimiento || "Sin fecha registrada"}</p>
                  {institucional && <p><strong>Renovaciones:</strong> {medicamento.renovacionesRestantes ?? "No registradas"} disponibles de {medicamento.renovacionesPermitidas ?? "—"}</p>}
                  {medicamento.tipoPropietario === "adulto_mayor" && (
                    <p>
                      <strong>Responsable/cuidador:</strong> {medicamento.cuidadorNombre || userData?.nombre || user?.displayName || "No registrado"}
                      {(medicamento.cuidadorCorreo || userData?.correo || user?.email)
                        ? ` · ${medicamento.cuidadorCorreo || userData?.correo || user.email}`
                        : ""}
                    </p>
                  )}
                  {vencido && <div className="med-expired-alert" role="alert">Medicamento vencido. No se pueden registrar tomas.</div>}
                  {institucional && <p><strong>Prescrito por:</strong> {medicamento.prescritoPor || "Institución"} · {medicamento.enteResponsable || "Centro de Salud"}</p>}
                </div>
                <div className="nutricion-actions">
                  <button type="button" className="nutricion-btn-sm" disabled={procesandoTomaId.has(medicamento.id) || vencido} onClick={() => registrarAdherencia(medicamento)}>
                    <Check size={14} aria-hidden="true" /> {procesandoTomaId.has(medicamento.id) ? "Registrando…" : "Registrar toma"}
                  </button>
                  {institucional ? (
                    <button type="button" className="nutricion-btn-sm" disabled={procesandoId.has(medicamento.id) || Number(medicamento.renovacionesRestantes) <= 0} onClick={() => pedirReposicion(medicamento)}>
                      <RefreshCw size={14} aria-hidden="true" /> {procesandoId.has(medicamento.id) ? "Solicitando…" : "Solicitar reposición"}
                    </button>
                  ) : (
                    <>
                      <Link to={`${base}/editar/${medicamento.id}${parametrosOwner}`} className="nutricion-btn-sm">
                        <Pencil size={14} aria-hidden="true" /> Editar
                      </Link>
                      <button type="button" className="nutricion-btn-sm is-danger" onClick={() => setAEliminar(medicamento)}>
                        <Trash2 size={14} aria-hidden="true" /> Eliminar
                      </button>
                      {medicamento.fotoURL && <Pill size={14} aria-hidden="true" />}
                    </>
                  )}
                  <Link
                    to="/salud/nueva"
                    state={{
                      tipoConsulta: "Medicina General",
                      motivo: `Renovación de receta médica: ${medicamento.nombre || medicamento.nombreMedicamento || "Medicamento"}`,
                    }}
                    className="nutricion-btn-sm"
                  >
                    Solicitar renovación en consulta
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(aEliminar)}
        danger
        title="Eliminar medicamento personal"
        description={aEliminar ? `¿Seguro que quieres eliminar "${aEliminar.nombre}" de este botiquín?` : ""}
        confirmLabel={ocupado ? "Eliminando…" : "Eliminar"}
        cancelLabel="Conservar"
        confirmDisabled={ocupado}
        onConfirm={confirmarEliminar}
        onCancel={() => { if (!ocupado) setAEliminar(null); }}
      />
      <ConfirmDialog
        open={Boolean(aEliminarDependiente)}
        danger
        title="Eliminar adulto mayor"
        description={aEliminarDependiente ? `¿Eliminar a ${aEliminarDependiente.nombreCompleto} de las personas a tu cargo?` : ""}
        confirmLabel={ocupado ? "Eliminando…" : "Eliminar"}
        cancelLabel="Conservar"
        confirmDisabled={ocupado}
        onConfirm={confirmarEliminarDependiente}
        onCancel={() => { if (!ocupado) setAEliminarDependiente(null); }}
      />
    </section>
  );
}
