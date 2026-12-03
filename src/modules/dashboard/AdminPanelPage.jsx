import { useEffect, useMemo, useState } from "react";
import { deleteApp, initializeApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
  signOut,
  updateProfile,
} from "firebase/auth";
import {
  Timestamp,
  collection,
  doc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
} from "firebase/firestore";
import { app, db } from "../../config/firebaseConfig";
import { subirImagen } from "../../shared/utils/storageHelper";
import { historialComoArray } from "../tramites/tramitesData";
import { useAuth } from "../auth/AuthContext";
import { Search } from "lucide-react";

const CONFIGURACION_ENTES = {
  admin_municipal: {
    area: "Infraestructura",
    bucket: "reportes",
    bandejas: [
      { id: "tramites", nombre: "tramites_comunidad", tipo: "tramite", label: "Trámites Comunitarios" },
      { id: "reportes", nombre: "reportes_infraestructura", tipo: "reporte", label: "Reportes Municipales" },
    ],
  },
  admin_salud: {
    area: "Nutrición",
    bucket: "nutricion",
    bandejas: [
      { id: "tramites", nombre: "tramites_comunidad", tipo: "tramite", label: "Trámites Comunitarios" },
      { id: "citas", nombre: "citas_nutricionales", tipo: "cita", label: "Citas y Salud" },
    ],
  },
  admin_farmacia: {
    area: "Farmacia",
    bucket: "medicamentos",
    bandejas: [
      { id: "tramites", nombre: "tramites_comunidad", tipo: "tramite", label: "Trámites Comunitarios" },
      { id: "medicamentos", nombre: "medicamentos_usuario", tipo: "medicamento", label: "Supervisión Farmacéutica" },
    ],
  },
};

function useColeccion(nombre, habilitada, campo, valor) {
  const [resultado, setResultado] = useState({
    registros: [],
    cargando: habilitada,
    error: false,
  });

  useEffect(() => {
    if (!habilitada) {
      setResultado({ registros: [], cargando: false, error: false });
      return undefined;
    }

    setResultado({ registros: [], cargando: true, error: false });
    const referencia = collection(db, nombre);
    const consulta = campo && valor
      ? query(referencia, where(campo, "==", valor))
      : referencia;

    return onSnapshot(
      consulta,
      (snapshot) => {
        setResultado({
          registros: snapshot.docs.map((registro) => ({
            ...registro.data(),
            id: registro.id,
          })),
          cargando: false,
          error: false,
        });
      },
      (error) => {
        console.error(`Error al escuchar ${nombre}:`, error);
        setResultado({ registros: [], cargando: false, error: true });
      },
    );
  }, [nombre, habilitada, campo, valor]);

  return resultado;
}

function normalizarTexto(valor) {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function estadoDe(registro, tipo) {
  return registro.estado
    || registro.status
    || registro.estatus
    || (tipo === "tramite" ? "Registrada" : "Pendiente");
}

function casoCerrado(estado) {
  return ["resuelta", "resuelto", "cerrada", "cerrado"].includes(normalizarTexto(estado));
}

function grupoEstado(estado) {
  const normalizado = normalizarTexto(estado);
  if (casoCerrado(estado)) return "resueltos";
  if (["registrada", "pendiente", "nueva", "nuevo"].includes(normalizado)) return "pendientes";
  return "proceso";
}

function prioridadDe(registro) {
  const prioridad = normalizarTexto(registro.prioridad ?? registro.severidad);
  if (prioridad === "alta") return "Alta";
  if (prioridad === "media") return "Media";
  if (prioridad === "baja") return "Baja";
  return "Sin prioridad";
}

function rangoPrioridad(registro) {
  const prioridad = prioridadDe(registro);
  return prioridad === "Alta" ? 0 : prioridad === "Media" ? 1 : prioridad === "Baja" ? 2 : 3;
}

function milisegundosDe(fecha) {
  if (fecha && typeof fecha.toDate === "function") return fecha.toDate().getTime();
  if (fecha && typeof fecha.seconds === "number") {
    return fecha.seconds * 1000 + Math.floor((fecha.nanoseconds || 0) / 1000000);
  }
  const tiempo = fecha ? new Date(fecha).getTime() : 0;
  return Number.isFinite(tiempo) ? tiempo : 0;
}

function marcaTiempoDe(registro) {
  if (!registro || typeof registro !== "object") return registro;
  return registro.timestamp
    ?? registro.fechaMs
    ?? registro.fecha
    ?? registro.fechaCierre
    ?? registro.actualizadoEn
    ?? registro.creadoEn
    ?? registro.fechaCita;
}

function mostrarFecha(fecha) {
  const tiempo = milisegundosDe(fecha);
  return tiempo
    ? new Intl.DateTimeFormat("es-CR", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "America/Costa_Rica",
    }).format(new Date(tiempo))
    : "—";
}

function textoDeValor(valor) {
  if (typeof valor === "string" || typeof valor === "number") return String(valor).trim();
  if (valor && typeof valor === "object") {
    return String(
      valor.nombreCompleto
      || valor.nombre
      || valor.nombreMedicamento
      || valor.nombrePaciente
      || valor.label
      || valor.descripcion
      || valor.email
      || valor.displayName
      || "",
    ).trim();
  }
  return "";
}

function primerTexto(registro, campos) {
  for (const campo of campos) {
    const texto = textoDeValor(registro[campo]);
    if (texto) return texto;
  }
  return "";
}

function historialOrdenado(registro) {
  return historialComoArray(registro.historial)
    .slice()
    .sort((a, b) => milisegundosDe(marcaTiempoDe(a)) - milisegundosDe(marcaTiempoDe(b)));
}

function nombreDe(registro, config) {
  if (config.tipo === "tramite") return registro.codigo || registro.id;
  if (config.tipo === "medicamento") {
    return primerTexto(registro, ["nombreMedicamento", "medicamentoNombre", "medicamento", "nombre", "titulo"])
      || registro.id;
  }
  if (config.tipo === "cita") {
    return primerTexto(registro, ["nombrePaciente", "pacienteNombre", "paciente", "nombreCompleto", "solicitante", "titulo"])
      || registro.id;
  }
  if (config.tipo === "reporte") {
    return primerTexto(registro, ["titulo", "asunto", "nombre", "codigo", "descripcion"])
      || registro.id;
  }
  return registro.titulo
    || registro.nombre
    || registro.nombreCompleto
    || registro.nombreMedicamento
    || registro.nombreEspecialista
    || registro.especialista
    || registro.descripcion
    || registro.id;
}

function detallesDeRegistro(registro, config) {
  if (config.tipo === "medicamento") {
    const stock = registro.cantidadDisponible ?? registro.stockDisponible ?? registro.stock;
    return [
      {
        etiqueta: "Dosis / detalle",
        valor: primerTexto(registro, ["dosis", "detalleDosis", "indicaciones", "detalle", "descripcion"]),
      },
      { etiqueta: "Solicitante", valor: solicitanteDe(registro) },
      stock !== undefined && stock !== null && String(stock).trim() !== ""
        ? {
          etiqueta: Number(stock) < 5 ? "Stock crítico" : "Cantidad disponible",
          valor: String(stock),
          critico: Number.isFinite(Number(stock)) && Number(stock) < 5,
        }
        : null,
    ].filter((detalle) => detalle && detalle.valor);
  }
  if (config.tipo === "cita") {
    return [
      { etiqueta: "Paciente", valor: solicitanteDe(registro) },
      {
        etiqueta: "Motivo",
        valor: primerTexto(registro, ["motivo", "motivoConsulta", "asunto", "descripcion"]),
      },
    ].filter((detalle) => detalle.valor);
  }
  if (config.tipo === "reporte") {
    return [
      { etiqueta: "Descripción", valor: primerTexto(registro, ["descripcion", "detalle", "titulo"]) },
      { etiqueta: "Ubicación", valor: primerTexto(registro, ["ubicacion", "direccion", "lugar", "direccionReporte"]) },
      { etiqueta: "Categoría", valor: primerTexto(registro, ["categoria", "categoriaReporte", "tipo"]) },
    ].filter((detalle) => detalle.valor);
  }
  return [{
    etiqueta: "",
    valor: primerTexto(registro, ["descripcion", "titulo"]) || "Sin descripción",
  }];
}

function descripcionBreve(registro, config) {
  const descripcion = String(registro.descripcion || registro.titulo || nombreDe(registro, config));
  return descripcion.length > 180 ? `${descripcion.slice(0, 177).trimEnd()}...` : descripcion;
}

function solicitanteDe(registro) {
  return primerTexto(registro, [
    "solicitante",
    "nombreSolicitante",
    "nombreUsuario",
    "usuarioNombre",
    "nombreCompleto",
    "paciente",
    "pacienteNombre",
    "nombrePaciente",
    "usuario",
  ]) || "No especificado";
}

function fechaRegistroDe(registro, config, cerrados) {
  if (cerrados) {
    return registro.fechaCierre || registro.actualizadoEn || registro.fecha || registro.creadoEn || registro.fechaCita;
  }
  if (config.tipo === "cita") {
    return registro.fechaCita || registro.fechaHora || registro.fecha || registro.creadoEn;
  }
  return registro.creadoEn || registro.fecha || registro.fechaCita || registro.fechaHora;
}

function fechaVisibleDe(registro, config, cerrados) {
  const fecha = fechaRegistroDe(registro, config, cerrados);
  const fechaTexto = mostrarFecha(fecha);
  if (cerrados || config.tipo !== "cita") return fechaTexto;

  const hora = primerTexto(registro, ["horaCita", "hora", "horaAtencion"]);
  const horaIncluida = typeof fecha === "string" && /(?:T|\s)\d{1,2}:\d{2}/.test(fecha);
  return hora && !horaIncluida ? `${fechaTexto} · ${hora}` : fechaTexto;
}

function evidenciaDe(registro) {
  const historial = historialOrdenado(registro).slice().reverse();
  return registro.evidenciaUrl
    || historial.find((entrada) => entrada.evidenciaUrl)?.evidenciaUrl
    || registro.fotoURL
    || registro.fotoUrl
    || registro.imagenURL
    || registro.imagenUrl
    || registro.imageUrl
    || registro.foto
    || registro.imagen
    || "";
}

function evidenciaCiudadanaDe(registro) {
  const historial = historialOrdenado(registro);
  return historial.find((entrada) => entrada.evidenciaUrl)?.evidenciaUrl
    || registro.fotoURL
    || registro.fotoUrl
    || registro.imagenURL
    || registro.imagenUrl
    || registro.imageUrl
    || registro.foto
    || registro.imagen
    || registro.evidenciaUrl
    || "";
}

function ultimaObservacion(registro) {
  const historial = historialOrdenado(registro).slice().reverse();
  return historial.find((entrada) => entrada.observacion)?.observacion
    || registro.observacionTecnica
    || registro.observacion
    || registro.indicacionesSeguimiento
    || "—";
}

function transicionesDisponibles(estado) {
  const estadoNormalizado = normalizarTexto(estado);
  if (casoCerrado(estado)) return [];
  if (["registrada", "pendiente"].includes(estadoNormalizado)) {
    return ["En Revisión", "En Atención"];
  }
  if (estadoNormalizado === "en revision") {
    return ["En Atención", "Resuelta", "Cerrada"];
  }
  if (estadoNormalizado === "en atencion") {
    return ["Resuelta", "Cerrada"];
  }
  return ["En Revisión", "En Atención", "Resuelta", "Cerrada"];
}

function MensajeColeccion({ datos, vacio }) {
  if (datos.cargando) {
    return <p className="admin-status" role="status">Cargando registros en tiempo real…</p>;
  }
  if (datos.error) {
    return <p className="admin-status admin-error" role="alert">No se pudieron cargar los registros. Revisa los permisos de Firestore e inténtalo de nuevo.</p>;
  }
  if (!datos.registros.length) return <p className="admin-status">{vacio}</p>;
  return null;
}

function VentanaGestion({ titulo, cerrar, children, className = "", estado }) {
  const esGestionCaso = className === "admin-case-modal";
  return (
    <div className={`admin-modal-backdrop${esGestionCaso ? " admin-case-modal-backdrop" : ""}`} onMouseDown={cerrar}>
      <section
        className={`admin-modal${className ? ` ${className}` : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-modal-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="admin-modal-heading">
          <div className="admin-modal-title">
            <h2 id="admin-modal-title">{titulo}</h2>
            {estado && <span className={`admin-state is-${grupoEstado(estado)}`}>{estado}</span>}
          </div>
          <button type="button" className="admin-close" onClick={cerrar} aria-label="Cerrar">
            Cerrar
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

function crearEvento({
  estado,
  observacion,
  uid,
  nombreEnte,
  rol,
  evidenciaUrl,
  enteResponsable = nombreEnte,
  tipoEvento = "gestion",
}) {
  return {
    estado,
    observacion,
    autor: nombreEnte,
    enteResponsable,
    rolEnte: rol,
    userId: uid,
    fecha: Timestamp.now(),
    evidenciaUrl: evidenciaUrl || "",
    tipoEvento,
  };
}

async function guardarGestion({
  config,
  registro,
  estado,
  observacion,
  enteResponsable,
  indicacionesSeguimiento,
  uid,
  nombreEnte,
  rol,
  evidenciaUrl,
}) {
  const referencia = doc(db, config.nombre, registro.id);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(referencia);
    const actual = snapshot.data();
    const estadoActual = actual ? estadoDe(actual, config.tipo) : "";

    if (!actual || normalizarTexto(estadoActual) !== normalizarTexto(estadoDe(registro, config.tipo))) {
      throw new Error("El estado cambió mientras gestionabas el caso. Actualiza la bandeja e inténtalo de nuevo.");
    }
    if (estado !== estadoActual && !transicionesDisponibles(estadoActual).includes(estado)) {
      throw new Error("La transición seleccionada ya no está disponible.");
    }

    const entrada = crearEvento({
      estado,
      observacion,
      uid,
      nombreEnte,
      rol,
      evidenciaUrl,
      enteResponsable,
    });
    const actualizacion = {
      estado,
      enteResponsable,
      observacionTecnica: observacion,
      actualizadoEn: serverTimestamp(),
      historial: [...historialComoArray(actual.historial), entrada],
    };

    if (evidenciaUrl) actualizacion.evidenciaUrl = evidenciaUrl;
    if (indicacionesSeguimiento) {
      actualizacion.indicacionesSeguimiento = indicacionesSeguimiento;
    }
    if (casoCerrado(estado)) actualizacion.fechaCierre = Timestamp.now();
    transaction.update(referencia, actualizacion);
  });
}

async function reabrirCaso({ config, registro, uid, nombreEnte, rol }) {
  const referencia = doc(db, config.nombre, registro.id);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(referencia);
    const actual = snapshot.data();
    const estadoActual = actual ? estadoDe(actual, config.tipo) : "";
    if (!actual || !casoCerrado(estadoActual)) {
      throw new Error("El caso ya no está cerrado. Actualiza la bandeja.");
    }

    const estado = normalizarTexto(estadoActual).startsWith("resuelt")
      ? "En Revisión"
      : "En Atención";
    const observacion = `Caso reabierto por ${nombreEnte}.`;
    const entrada = crearEvento({
      estado,
      observacion,
      uid,
      nombreEnte,
      rol,
      evidenciaUrl: actual.evidenciaUrl || "",
      enteResponsable: nombreEnte,
      tipoEvento: "reapertura",
    });
    transaction.update(referencia, {
      estado,
      enteResponsable: nombreEnte,
      actualizadoEn: serverTimestamp(),
      fechaCierre: null,
      fechaReapertura: Timestamp.now(),
      historial: [...historialComoArray(actual.historial), entrada],
    });
  });
}

function GestionCaso({ gestion, uid, rol, nombreEnte, bucket, guardar, cerrar }) {
  const { config, registro } = gestion;
  const estadoActual = estadoDe(registro, config.tipo);
  const opciones = transicionesDisponibles(estadoActual);
  const evidencia = evidenciaCiudadanaDe(registro);
  const observacionesAnteriores = historialOrdenado(registro)
    .slice()
    .reverse()
    .filter((entrada) => String(entrada.observacion || "").trim());
  const [archivo, setArchivo] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const cerrarModal = () => {
    if (!guardando) cerrar();
  };

  async function enviar(event) {
    event.preventDefault();
    if (guardando) return;

    const datos = new FormData(event.currentTarget);
    const estado = String(datos.get("estado") || estadoActual);
    const observacion = String(datos.get("observacion") || "").trim();
    const enteResponsable = String(datos.get("enteResponsable") || "").trim();
    const indicacionesSeguimiento = String(datos.get("indicaciones") || "").trim();
    if (!observacion || observacion.length > 1000 || !enteResponsable) {
      setError("Ingresa el ente responsable y una observación técnica de hasta 1000 caracteres.");
      return;
    }

    setGuardando(true);
    setError("");
    let guardado = false;
    try {
      const evidenciaUrl = archivo ? await subirImagen(archivo, bucket) : "";
      await guardarGestion({
        config,
        registro,
        estado,
        observacion,
        enteResponsable,
        indicacionesSeguimiento,
        uid,
        nombreEnte,
        rol,
        evidenciaUrl,
      });
      guardado = true;
    } catch (errorGuardar) {
      console.error(`Error al guardar ${config.nombre}:`, errorGuardar);
      setError(errorGuardar.code
        ? `No se pudo guardar el caso (${errorGuardar.code}).`
        : errorGuardar.message || "No se pudo guardar el caso.");
    } finally {
      setGuardando(false);
    }
    if (guardado) guardar("Cambios guardados.");
  }

  return (
    <VentanaGestion
      titulo={`Gestionar ${nombreDe(registro, config)}`}
      cerrar={cerrarModal}
      className="admin-case-modal"
      estado={estadoActual}
    >
      <div className="admin-case-columns">
        <section className="admin-case-expedient">
          <h3>Expediente del ciudadano</h3>
          <dl className="admin-detail-grid">
            <div className="admin-detail-code"><dt>Código del caso</dt><dd>{nombreDe(registro, config)}</dd></div>
            <div><dt>Área</dt><dd>{registro.area || config.area}</dd></div>
            <div><dt>Prioridad</dt><dd><span className={`admin-priority is-${normalizarTexto(prioridadDe(registro)).replace(/\s/g, "-")}`}>{prioridadDe(registro)}</span></dd></div>
            <div><dt>Estado actual</dt><dd>{estadoActual}</dd></div>
            <div><dt>Fecha de registro</dt><dd>{mostrarFecha(registro.creadoEn || registro.fecha || registro.fechaCita)}</dd></div>
          </dl>
          <div className="admin-report-description">
            <h4>Descripción del reporte</h4>
            <p className="admin-record-description">
              {registro.descripcion || registro.titulo || nombreDe(registro, config)}
            </p>
            {evidencia && (
              <a className="admin-image-link" href={evidencia} target="_blank" rel="noreferrer">
                <img src={evidencia} alt="Fotografía reportada por el ciudadano" />
                <span>Fotografía del reporte</span>
              </a>
            )}
          </div>
          {observacionesAnteriores.length > 0 && (
            <section className="admin-previous-observations" aria-label="Observaciones anteriores">
              <h4>Observaciones anteriores</h4>
              <ol>
                {observacionesAnteriores.map((entrada, indice) => (
                  <li key={`${milisegundosDe(marcaTiempoDe(entrada))}-${indice}`}>
                    <strong>{entrada.estado || "Observación"}</strong>
                    <span>{mostrarFecha(marcaTiempoDe(entrada))} · {entrada.autor || entrada.rolEnte || "Institución"}</span>
                    <p>{entrada.observacion}</p>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </section>

        <section className="admin-case-resolution">
          <h3>Resolución institucional</h3>
          <form id="admin-case-resolution-form" className="admin-form" onSubmit={enviar}>
            <label>
              Siguiente estado permitido
              <select name="estado" defaultValue={estadoActual} required>
                <option value={estadoActual}>{estadoActual}</option>
                {opciones.map((opcion) => <option key={opcion} value={opcion}>{opcion}</option>)}
              </select>
            </label>
            <label>
              Ente responsable
              <input name="enteResponsable" defaultValue={registro.enteResponsable || nombreEnte} maxLength={120} required />
            </label>
            <label>
              Observación técnica
              <textarea
                name="observacion"
                rows={4}
                maxLength={1000}
                defaultValue=""
                required
              />
            </label>
            {config.tipo === "cita" && (
              <label>
                Indicaciones de seguimiento
                <textarea name="indicaciones" rows={3} maxLength={1000} defaultValue={registro.indicacionesSeguimiento || ""} />
              </label>
            )}
            <label className="admin-evidence-upload" htmlFor="admin-case-evidence">
              <span className="admin-evidence-upload-title">Adjuntar evidencia fotográfica institucional</span>
              <span className="admin-evidence-upload-selection">
                <span className="admin-evidence-upload-button">Seleccionar imagen</span>
                <span className="admin-evidence-upload-name">
                  {archivo ? archivo.name : "Ningún archivo seleccionado"}
                </span>
              </span>
              <input
                id="admin-case-evidence"
                type="file"
                accept="image/*"
                style={{ display: "none" }}
                onChange={(event) => setArchivo(event.target.files?.[0] || null)}
              />
            </label>
            {error && <p className="admin-error" role="alert">{error}</p>}
          </form>
        </section>
      </div>
      <div className="admin-modal-footer">
        <button type="button" className="admin-cancel-button" onClick={cerrarModal} disabled={guardando}>
          Cancelar
        </button>
        <button
          type="submit"
          form="admin-case-resolution-form"
          className="btn-primary admin-save-button"
          disabled={guardando}
        >
          {guardando ? "Guardando…" : "Guardar cambios"}
        </button>
      </div>
    </VentanaGestion>
  );
}

function Evidencia({ registro }) {
  const url = evidenciaDe(registro);
  if (!url) return <span className="admin-evidence-empty">Sin evidencia</span>;
  return (
    <a className="admin-evidence-link" href={url} target="_blank" rel="noreferrer">
      Ver fotografía
    </a>
  );
}

function DetalleCaso({ config, registro, cerrar, imprimir }) {
  const historial = historialOrdenado(registro);
  return (
    <VentanaGestion titulo={`Comprobante · ${nombreDe(registro, config)}`} cerrar={cerrar}>
      <div className="admin-receipt-detail">
        <dl className="admin-detail-grid">
          <div><dt>Código</dt><dd>{nombreDe(registro, config)}</dd></div>
          <div><dt>Módulo / Área</dt><dd>{registro.area || config.area}</dd></div>
          <div><dt>Estado</dt><dd>{estadoDe(registro, config.tipo)}</dd></div>
          <div><dt>Prioridad</dt><dd>{prioridadDe(registro)}</dd></div>
          <div><dt>Ente responsable</dt><dd>{registro.enteResponsable || "—"}</dd></div>
          <div><dt>Fecha de registro</dt><dd>{mostrarFecha(registro.creadoEn || registro.fecha || registro.fechaCita)}</dd></div>
        </dl>
        <h3>Descripción del reporte</h3>
        <p className="admin-record-description">{registro.descripcion || registro.titulo || nombreDe(registro, config)}</p>
        <h3>Historial de cambios y observaciones</h3>
        {historial.length ? (
          <ol className="admin-case-history">
            {historial.map((entrada, indice) => (
              <li key={`${milisegundosDe(entrada.fecha)}-${indice}`}>
                <strong>{entrada.estado || "Movimiento"}</strong>
                <span>{mostrarFecha(entrada.fecha)} · {entrada.autor || entrada.rolEnte || "Institución"}</span>
                <p>{entrada.observacion || "Sin observación técnica."}</p>
                {entrada.evidenciaUrl && (
                  <a href={entrada.evidenciaUrl} target="_blank" rel="noreferrer">Ver evidencia</a>
                )}
              </li>
            ))}
          </ol>
        ) : <p className="admin-status">No hay movimientos registrados.</p>}
        <div className="admin-modal-actions">
          <button type="button" className="admin-action-button" onClick={() => imprimir(config, registro)}>
            Imprimir Comprobante
          </button>
        </div>
      </div>
    </VentanaGestion>
  );
}

function BandejaCasos({ config, areaEnte, datos, abrir, onReabrir, mensajeError, imprimirTodos, imprimirCaso, totalCerrados, impresionDisponible }) {
  const [vista, setVista] = useState("pendientes");
  const [busqueda, setBusqueda] = useState("");
  const [prioridadFiltro, setPrioridadFiltro] = useState("todas");
  const [detalle, setDetalle] = useState(null);
  const conteos = datos.registros.reduce((conteo, registro) => {
    conteo[grupoEstado(estadoDe(registro, config.tipo))] += 1;
    return conteo;
  }, { pendientes: 0, proceso: 0, resueltos: 0 });
  const cerrados = vista === "resueltos";
  const term = normalizarTexto(busqueda);
  const registros = datos.registros
    .filter((registro) => grupoEstado(estadoDe(registro, config.tipo)) === vista)
    .filter((registro) => prioridadFiltro === "todas" || prioridadDe(registro) === prioridadFiltro)
    .filter((registro) => {
      if (!term) return true;
      return normalizarTexto([
        nombreDe(registro, config),
        ...detallesDeRegistro(registro, config).map((detalle) => detalle.valor),
        registro.codigo,
        registro.titulo,
        registro.nombreCompleto,
        registro.nombreMedicamento,
        registro.descripcion,
        registro.area,
        registro.id,
      ].join(" ")).includes(term);
    })
    .sort((a, b) => {
      if (!cerrados) {
        const diferenciaPrioridad = rangoPrioridad(a) - rangoPrioridad(b);
        if (diferenciaPrioridad) return diferenciaPrioridad;
      }
      const fechaA = milisegundosDe(fechaRegistroDe(a, config, cerrados));
      const fechaB = milisegundosDe(fechaRegistroDe(b, config, cerrados));
      return fechaB - fechaA;
    });

  const encabezadoSolicitud = config.tipo === "medicamento"
    ? "Medicamento"
    : config.tipo === "cita"
      ? "Paciente"
      : config.tipo === "reporte"
        ? "Reporte"
        : "Código / Solicitud";
  const vistas = [
    { id: "pendientes", label: "Pendientes" },
    { id: "proceso", label: "En Proceso" },
    { id: "resueltos", label: "Resueltas" },
  ];

  return (
    <section className="admin-card">
      <div className="admin-section-heading">
        <div>
          <h2>{config.label}</h2>
          <p>{config.tipo === "tramite" ? `Área a cargo: ${config.area || areaEnte}` : `Gestión de ${config.label.toLowerCase()}.`}</p>
        </div>
        {cerrados && (
          <button
            type="button"
            className="admin-action-button"
            onClick={() => imprimirTodos(config)}
            disabled={!totalCerrados || !impresionDisponible}
          >
            Imprimir Reportes Realizados
          </button>
        )}
      </div>
      <div className="admin-queue-tabs" role="tablist" aria-label={`Etapas de ${config.label}`}>
        {vistas.map(({ id, label }) => (
          <button
            type="button"
            role="tab"
            aria-selected={vista === id}
            className={`admin-queue-tab is-${id}${vista === id ? " is-active" : ""}`}
            key={id}
            onClick={() => setVista(id)}
          >
            <span>{label}</span>
            <b>{conteos[id]}</b>
          </button>
        ))}
      </div>
      {mensajeError && <p className="admin-error" role="alert">{mensajeError}</p>}
      <div className="admin-control-row">
        <label className="admin-search-field">
          <span>Buscar por código o palabra clave</span>
          <span className="admin-search-input">
            <Search size={17} aria-hidden="true" />
            <input
              type="search"
              value={busqueda}
              onChange={(event) => setBusqueda(event.target.value)}
              placeholder="Código, asunto o descripción"
            />
          </span>
        </label>
        <label className="admin-priority-filter">
          <span>Prioridad</span>
          <select value={prioridadFiltro} onChange={(event) => setPrioridadFiltro(event.target.value)}>
            <option value="todas">Todas</option>
            <option value="Alta">Alta</option>
            <option value="Media">Media</option>
            <option value="Baja">Baja</option>
          </select>
        </label>
        <button
          type="button"
          className="admin-clear-button"
          onClick={() => {
            setBusqueda("");
            setPrioridadFiltro("todas");
          }}
          disabled={!busqueda && prioridadFiltro === "todas"}
        >
          Limpiar filtros
        </button>
      </div>
      {datos.cargando && <MensajeColeccion datos={datos} vacio="" />}
      {datos.error && <MensajeColeccion datos={datos} vacio="" />}
      {!datos.cargando && !datos.error && !registros.length && (
        <p className="admin-status">
          {conteos[vista] ? "No hay solicitudes que coincidan con los filtros." : "No hay solicitudes en esta etapa."}
        </p>
      )}
      {!datos.cargando && !datos.error && registros.length > 0 && (
        <div className="admin-table-wrap admin-case-table-wrap">
          <table className={`data-table admin-table admin-case-table${cerrados ? " is-closed" : ""}`}>
            <thead>
              {cerrados ? (
                  <tr><th>{encabezadoSolicitud}</th><th>Fecha de cierre</th><th>Estado / Prioridad</th><th>Ente responsable</th><th>Observación técnica</th><th>Evidencia</th><th>Acciones</th></tr>
              ) : (
                  <tr><th>{encabezadoSolicitud}</th><th>Fecha</th><th>Estado / Prioridad</th><th>Observación reciente</th><th>Evidencia</th><th>Acciones</th></tr>
              )}
            </thead>
            <tbody>
              {registros.map((registro) => {
                const historial = historialOrdenado(registro);
                const cierre = historial.slice().reverse().find((entrada) => casoCerrado(entrada.estado));
                const observacion = cierre?.observacion || ultimaObservacion(registro);
                const detalles = detallesDeRegistro(registro, config);
                return (
                  <tr key={registro.id}>
                    <td data-label={encabezadoSolicitud}>
                      <strong>{nombreDe(registro, config)}</strong>
                      {detalles.map((detalle, indice) => (
                        <span
                          className={`admin-record-subtitle${detalle.critico ? " admin-stock-critical" : ""}`}
                          key={`${detalle.etiqueta}-${indice}`}
                        >
                          {detalle.etiqueta ? `${detalle.etiqueta}: ` : ""}
                          {detalle.valor}
                        </span>
                      ))}
                    </td>
                    <td data-label={cerrados ? "Fecha de cierre" : "Fecha"}>{cerrados
                      ? mostrarFecha(registro.fechaCierre || cierre?.fecha || registro.actualizadoEn)
                      : fechaVisibleDe(registro, config, false)}
                    </td>
                    <td data-label="Estado / Prioridad">
                      <div className="admin-case-state-stack">
                        <span className={`admin-state is-${grupoEstado(estadoDe(registro, config.tipo))}`}>{estadoDe(registro, config.tipo)}</span>
                        <span className={`admin-priority is-${normalizarTexto(prioridadDe(registro)).replace(/\s/g, "-")}`}>{prioridadDe(registro)}</span>
                      </div>
                    </td>
                    {cerrados ? (
                      <>
                        <td data-label="Ente responsable">{registro.enteResponsable || cierre?.autor || cierre?.rolEnte || "—"}</td>
                        <td data-label="Observación técnica">{observacion}</td>
                      </>
                    ) : <td data-label="Observación reciente">{ultimaObservacion(registro)}</td>}
                    <td data-label="Evidencia"><Evidencia registro={registro} /></td>
                    <td data-label="Acciones">
                      <div className="admin-row-actions">
                        {cerrados ? (
                          <>
                            <button
                              type="button"
                              className="admin-action-button admin-action-detail"
                              onClick={() => setDetalle({ config, registro })}
                            >
                              Detalle
                            </button>
                            <button
                              type="button"
                              className="admin-action-button admin-action-print"
                              aria-label={`Imprimir comprobante de ${nombreDe(registro, config)}`}
                              onClick={() => imprimirCaso(config, registro)}
                            >
                              Imprimir
                            </button>
                            <button
                              type="button"
                              className="admin-action-button admin-action-reopen"
                              onClick={() => onReabrir(config, registro)}
                            >
                              Reabrir
                            </button>
                          </>
                        ) : (
                          <button type="button" className="admin-action-button admin-action-detail" onClick={() => abrir(config, registro)}>
                            Gestionar
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {detalle && (
        <DetalleCaso
          config={detalle.config}
          registro={detalle.registro}
          cerrar={() => setDetalle(null)}
          imprimir={imprimirCaso}
        />
      )}
    </section>
  );
}

function filasDeAuditoria(configuraciones, fuentes, nombreEnte) {
  return configuraciones.flatMap((config) => {
    const registros = fuentes[config.nombre]?.registros || [];
    return registros.flatMap((registro) => {
      const historial = historialOrdenado(registro);
      const movimientos = historial.length
        ? historial
        : [{
          estado: estadoDe(registro, config.tipo),
          observacion: ultimaObservacion(registro),
          autor: registro.enteResponsable || nombreEnte,
          fecha: marcaTiempoDe(registro),
          tipoEvento: "registro",
        }];
      return movimientos.map((movimiento) => ({
        config,
        registro,
        codigo: nombreDe(registro, config),
        asunto: descripcionBreve(registro, config),
        area: registro.area || config.area,
        estado: estadoDe(registro, config.tipo),
        accion: movimiento.tipoEvento === "reapertura"
          ? "Caso reabierto"
          : movimiento.tipoEvento === "registro"
            ? "Registro inicial"
            : `Estado actualizado a ${movimiento.estado || estadoDe(registro, config.tipo)}`,
        responsable: movimiento.autor || movimiento.rolEnte || registro.enteResponsable || nombreEnte,
        fecha: marcaTiempoDe(movimiento) || marcaTiempoDe(registro),
        observacion: movimiento.observacion || "—",
      }));
    });
  }).sort((a, b) => milisegundosDe(b.fecha) - milisegundosDe(a.fecha));
}

function valorFechaLocal(fecha) {
  const tiempo = milisegundosDe(fecha);
  if (!tiempo) return "";
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Costa_Rica",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(tiempo));
  const valores = Object.fromEntries(partes.map(({ type, value }) => [type, value]));
  return `${valores.year}-${valores.month}-${valores.day}`;
}

function AuditoriaInstitucional({ filas, cargando, error, imprimir }) {
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [estadoFiltro, setEstadoFiltro] = useState("todos");
  const [buscarCodigo, setBuscarCodigo] = useState("");
  const filtradas = filas.filter((fila) => {
    const fecha = valorFechaLocal(fila.fecha);
    const coincideDesde = !desde || fecha >= desde;
    const coincideHasta = !hasta || fecha <= hasta;
    const coincideEstado = estadoFiltro === "todos"
      || (estadoFiltro === "cerrados" && grupoEstado(fila.estado) === "resueltos")
      || (estadoFiltro === "pendientes" && grupoEstado(fila.estado) === "pendientes")
      || (estadoFiltro === "proceso" && grupoEstado(fila.estado) === "proceso");
    const coincideCodigo = !buscarCodigo.trim()
      || String(fila.codigo || "").toLocaleLowerCase().includes(buscarCodigo.trim().toLocaleLowerCase());
    return coincideDesde && coincideHasta && coincideEstado && coincideCodigo;
  });

  return (
    <div className="admin-audit-layout">
      <section className="admin-card admin-audit-controls">
        <div className="admin-audit-heading">
          <div>
            <span className="admin-eyebrow">Control y trazabilidad</span>
            <h2>Auditoría Institucional</h2>
            <p>Movimientos registrados para este ente, ordenados por fecha y hora.</p>
          </div>
        </div>
        <div className="admin-audit-filters">
          <label>
            Desde
            <input type="date" value={desde} onChange={(event) => setDesde(event.target.value)} />
          </label>
          <label>
            Hasta
            <input type="date" value={hasta} onChange={(event) => setHasta(event.target.value)} />
          </label>
          <label>
            Estado
            <select value={estadoFiltro} onChange={(event) => setEstadoFiltro(event.target.value)}>
              <option value="todos">Todos los estados</option>
              <option value="pendientes">Pendientes</option>
              <option value="proceso">En proceso</option>
              <option value="cerrados">Resueltos / Cerrados</option>
            </select>
          </label>
          <label>
            Buscar código
            <input
              type="search"
              value={buscarCodigo}
              onChange={(event) => setBuscarCodigo(event.target.value)}
              placeholder="Código del caso"
            />
          </label>
          <button
            type="button"
            className="admin-action-button admin-primary-action"
            onClick={() => imprimir(filtradas)}
            disabled={cargando || error}
          >
            Imprimir Auditoría
          </button>
        </div>
      </section>

      <section className="admin-card admin-audit-history">
        <div className="admin-audit-history-heading">
          <h3>Historial de movimientos</h3>
          <span>{filtradas.length} {filtradas.length === 1 ? "movimiento" : "movimientos"}</span>
        </div>
        {cargando && <p className="admin-status" role="status">Cargando movimientos institucionales…</p>}
        {error && <p className="admin-status admin-error" role="alert">No se pudieron cargar todos los movimientos del ente.</p>}
        {!cargando && !error && !filtradas.length && <p className="admin-status">No hay movimientos que coincidan con los filtros.</p>}
        {!cargando && !error && Boolean(filtradas.length) && (
          <div className="admin-table-wrap admin-audit-table-wrap">
            <table className="data-table admin-table admin-audit-table">
              <thead>
                <tr>
                  <th>Código del caso</th>
                  <th>Módulo / Área</th>
                  <th>Estado actual</th>
                  <th>Última acción registrada</th>
                  <th>Ente / Funcionario responsable</th>
                  <th>Fecha y hora</th>
                  <th>Observación técnica</th>
                </tr>
              </thead>
              <tbody>
                {filtradas.map((fila, indice) => (
                  <tr key={`${fila.registro.id}-${milisegundosDe(fila.fecha)}-${indice}`}>
                    <td data-label="Código del caso">{fila.codigo}</td>
                    <td data-label="Módulo / Área">{fila.area}</td>
                    <td data-label="Estado actual"><span className={`admin-state is-${grupoEstado(fila.estado)}`}>{fila.estado}</span></td>
                    <td data-label="Última acción registrada">{fila.accion}</td>
                    <td data-label="Ente / Funcionario responsable">{fila.responsable}</td>
                    <td data-label="Fecha y hora">{mostrarFecha(fila.fecha)}</td>
                    <td data-label="Observación técnica">{fila.observacion}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function AdminPrintDocument({ payload, nombreEnte }) {
  if (!payload) return null;
  const emision = mostrarFecha(payload.emitidoEn);
  const historial = payload.registro ? historialOrdenado(payload.registro) : [];
  const fotos = payload.registro
    ? [...new Set([evidenciaCiudadanaDe(payload.registro), ...historial.map((entrada) => entrada.evidenciaUrl)].filter(Boolean))]
    : [];
  return (
    <article className={`admin-print-document print-${payload.tipo}`}>
      <header className="admin-print-header">
        <div className="admin-print-brand">
          <img src="/img/Favicon.png" alt="" />
          <div>
            <strong>Costa Rica Conecta</strong>
            <span>{nombreEnte}</span>
          </div>
        </div>
        <div className="admin-print-meta">
          <strong>{payload.titulo}</strong>
          <span>Emitido: {emision}</span>
        </div>
      </header>
      {payload.tipo === "auditoria" && (
        <table className="admin-print-table">
          <thead><tr><th>Código</th><th>Asunto / Descripción breve</th><th>Estado</th><th>Responsable</th><th>Fecha</th><th>Observación técnica</th></tr></thead>
          <tbody>{payload.filas.map((fila, indice) => (
            <tr key={`${fila.registro.id}-${milisegundosDe(fila.fecha)}-${indice}`}>
              <td>{fila.codigo}</td><td>{fila.asunto}</td><td>{fila.estado}</td>
              <td>{fila.responsable}</td><td>{mostrarFecha(fila.fecha)}</td><td>{fila.observacion}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {payload.tipo === "reportes" && (
        <table className="admin-print-table">
          <thead><tr><th>Código</th><th>Asunto / Descripción breve</th><th>Estado</th><th>Responsable</th><th>Fecha</th><th>Observación técnica</th></tr></thead>
          <tbody>{payload.casos.map(({ config, registro }) => (
            <tr key={`${config.nombre}-${registro.id}`}>
              <td>{nombreDe(registro, config)}</td><td>{descripcionBreve(registro, config)}</td>
              <td>{estadoDe(registro, config.tipo)}</td>
              <td>{registro.enteResponsable || nombreEnte}</td>
              <td>{mostrarFecha(registro.fechaCierre || registro.actualizadoEn)}</td><td>{ultimaObservacion(registro)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {payload.tipo === "comprobante" && (
        <section className="admin-print-receipt">
          <dl>
            <div><dt>Código del caso</dt><dd>{nombreDe(payload.registro, payload.config)}</dd></div>
            <div><dt>Solicitante</dt><dd>{solicitanteDe(payload.registro)}</dd></div>
            <div><dt>Estado</dt><dd>{estadoDe(payload.registro, payload.config.tipo)}</dd></div>
            <div><dt>Ente / Funcionario responsable</dt><dd>{payload.registro.enteResponsable || nombreEnte}</dd></div>
            <div><dt>Fecha</dt><dd>{mostrarFecha(payload.registro.fechaCierre || payload.registro.actualizadoEn || payload.registro.creadoEn || payload.registro.fecha)}</dd></div>
            <div><dt>Asunto / Descripción breve</dt><dd>{descripcionBreve(payload.registro, payload.config)}</dd></div>
          </dl>
          <h2>Historial de cambios y observaciones técnicas</h2>
          {historial.length ? <ol>{historial.map((entrada, indice) => (
            <li key={`${milisegundosDe(entrada.fecha)}-${indice}`}>
              <strong>{entrada.estado || "Movimiento"}</strong>
              <span>{mostrarFecha(entrada.fecha)} · {entrada.autor || entrada.rolEnte || nombreEnte}</span>
              <p>{entrada.observacion || "Sin observación técnica."}</p>
            </li>
          ))}</ol> : <p>{ultimaObservacion(payload.registro)}</p>}
          {fotos.length > 0 && <div className="admin-print-photos">
            <h2>Evidencia fotográfica</h2>
            {fotos.map((url) => <img src={url} alt="Evidencia fotográfica del caso" key={url} />)}
          </div>}
          {!fotos.length && <p className="admin-print-no-evidence">Sin evidencia fotográfica adjunta.</p>}
        </section>
      )}
    </article>
  );
}

function CuentasDelEnte({ rol, nombreEnte, uid }) {
  const cuentas = useColeccion("usuarios", true, "rol", rol);
  const [nombre, setNombre] = useState("");
  const [usuario, setUsuario] = useState("");
  const [contrasena, setContrasena] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState(null);

  async function registrar(event) {
    event.preventDefault();
    if (guardando) return;
    const usuarioCorreo = usuario.trim().toLowerCase();
    if (!nombre.trim()) {
      setAviso({ error: true, texto: "Escribe el nombre completo de la persona." });
      return;
    }
    if (!/^[a-z0-9._%+-]+$/.test(usuarioCorreo)) {
      setAviso({ error: true, texto: "Escribe un nombre de usuario válido antes del dominio institucional." });
      return;
    }

    setGuardando(true);
    setAviso(null);
    const correo = `${usuarioCorreo}@costaricaconecta.cr`;
    let appSecundaria;
    let authSecundario;
    let nuevaCuenta;
    let errorOperacion;

    try {
      appSecundaria = initializeApp(app.options, "SecondaryAdminCreator");
      authSecundario = getAuth(appSecundaria);
      const credencial = await createUserWithEmailAndPassword(authSecundario, correo, contrasena);
      nuevaCuenta = credencial.user;
      await updateProfile(nuevaCuenta, { displayName: nombre.trim() });
      await setDoc(doc(db, "usuarios", nuevaCuenta.uid), {
        nombre: nombre.trim(),
        correo,
        rol,
        creadoPor: uid,
        creadoEn: serverTimestamp(),
      });
    } catch (error) {
      errorOperacion = error;
      if (nuevaCuenta) {
        try {
          await deleteUser(nuevaCuenta);
        } catch (errorLimpieza) {
          console.error("No se pudo revertir la cuenta institucional incompleta:", errorLimpieza);
        }
      }
    } finally {
      if (authSecundario) {
        try {
          await signOut(authSecundario);
        } catch (errorLimpieza) {
          console.error("No se pudo cerrar la sesión secundaria:", errorLimpieza);
          if (!errorOperacion) errorOperacion = errorLimpieza;
        }
      }
      if (appSecundaria) {
        try {
          await deleteApp(appSecundaria);
        } catch (errorLimpieza) {
          console.error("No se pudo eliminar la instancia secundaria:", errorLimpieza);
          if (!errorOperacion) errorOperacion = errorLimpieza;
        }
      }
    }

    if (errorOperacion) {
      console.error("Error al crear la cuenta institucional:", errorOperacion);
      const texto = errorOperacion.code === "auth/email-already-in-use"
        ? "Ese correo institucional ya está registrado."
        : errorOperacion.code === "auth/weak-password"
          ? "La contraseña debe tener al menos 6 caracteres."
          : errorOperacion.code
            ? `No se pudo crear la cuenta (${errorOperacion.code}).`
            : errorOperacion.message || "No se pudo crear la cuenta institucional.";
      setAviso({ error: true, texto });
    } else {
      setNombre("");
      setUsuario("");
      setContrasena("");
      setAviso({ texto: "Cuenta institucional creada." });
    }
    setGuardando(false);
  }

  return (
    <section className="admin-card admin-accounts">
      <div className="admin-section-heading">
        <div>
          <h2>Cuentas del Ente</h2>
          <p>Registra personas autorizadas para {nombreEnte}.</p>
        </div>
      </div>
      <form className="admin-form admin-account-form" onSubmit={registrar}>
        <label>
          Nombre completo
          <input value={nombre} onChange={(event) => setNombre(event.target.value)} maxLength={120} required />
        </label>
        <label>
          Correo institucional
          <span className="admin-domain-field">
            <input
              value={usuario}
              onChange={(event) => setUsuario(event.target.value)}
              autoComplete="username"
              aria-label="Usuario institucional"
              required
            />
            <span>@costaricaconecta.cr</span>
          </span>
        </label>
        <label>
          Contraseña temporal
          <input
            type="password"
            value={contrasena}
            onChange={(event) => setContrasena(event.target.value)}
            autoComplete="new-password"
            minLength={6}
            required
          />
        </label>
        <p className="admin-role-lock">Rol asignado automáticamente: <strong>{rol}</strong></p>
        {aviso && <p className={aviso.error ? "admin-error" : "admin-success"} role={aviso.error ? "alert" : "status"}>{aviso.texto}</p>}
        <button type="submit" className="btn-primary" disabled={guardando}>
          {guardando ? "Creando cuenta…" : "Crear cuenta del ente"}
        </button>
      </form>

      <div className="admin-account-list">
        <h3>Cuentas activas de {nombreEnte}</h3>
        <MensajeColeccion datos={cuentas} vacio="No hay cuentas registradas con este rol." />
        {!cuentas.cargando && !cuentas.error && cuentas.registros.length > 0 && (
          <div className="admin-table-wrap">
            <table className="data-table admin-table">
              <thead><tr><th>Nombre</th><th>Correo institucional</th><th>Registro</th></tr></thead>
              <tbody>
                {cuentas.registros.map((cuenta) => (
                  <tr key={cuenta.id}>
                    <td>{cuenta.nombre || "Usuario"}</td>
                    <td>{cuenta.correo || "—"}</td>
                    <td>{mostrarFecha(cuenta.creadoEn)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

export function AdminPanelPage() {
  const { user, userData, rol, esAdmin, nombreEnte } = useAuth();
  const config = CONFIGURACION_ENTES[rol];
  const area = config?.area || "";
  const tramites = useColeccion("tramites_comunidad", esAdmin, "area", area);
  const reportes = useColeccion("reportes_infraestructura", rol === "admin_municipal");
  const citas = useColeccion("citas_nutricionales", rol === "admin_salud");
  const medicamentos = useColeccion("medicamentos_usuario", rol === "admin_farmacia");
  const [pestana, setPestana] = useState("tramites");
  const [gestion, setGestion] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [printPayload, setPrintPayload] = useState(null);

  const pestanas = useMemo(() => [
    ...(config?.bandejas || []),
    { id: "auditoria", label: "Auditoría" },
    { id: "cuentas", label: "Cuentas del Ente" },
  ], [config]);

  useEffect(() => {
    if (!pestanas.some((opcion) => opcion.id === pestana)) {
      setPestana(pestanas[0]?.id || "tramites");
      setGestion(null);
    }
  }, [pestanas, pestana]);

  useEffect(() => {
    if (!aviso) return undefined;
    const timer = window.setTimeout(() => setAviso(null), 4500);
    return () => window.clearTimeout(timer);
  }, [aviso]);

  useEffect(() => {
    if (!printPayload) return undefined;
    const scrollActual = window.scrollY;
    const restaurarScroll = () => window.scrollTo({ top: scrollActual, behavior: "instant" });
    const timer = window.setTimeout(() => {
      window.print();
      restaurarScroll();
    }, 100);
    const limpiar = () => {
      restaurarScroll();
      setPrintPayload(null);
    };
    window.addEventListener("afterprint", limpiar);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("afterprint", limpiar);
    };
  }, [printPayload]);

  const datosPorNombre = {
    tramites_comunidad: tramites,
    reportes_infraestructura: reportes,
    citas_nutricionales: citas,
    medicamentos_usuario: medicamentos,
  };
  const bandejaActiva = config?.bandejas.find((bandeja) => bandeja.id === pestana);
  const datosIndicadores = (config?.bandejas || []).map((bandeja) => datosPorNombre[bandeja.nombre]);
  const indicadoresCargando = datosIndicadores.some((datos) => datos?.cargando);
  const indicadoresError = datosIndicadores.some((datos) => datos?.error);
  const resumenCasos = datosIndicadores.reduce((resumen, datos) => {
    (datos?.registros || []).forEach((registro) => {
      resumen[grupoEstado(estadoDe(registro, "tramite"))] += 1;
    });
    return resumen;
  }, { pendientes: 0, proceso: 0, resueltos: 0 });
  const filasAuditoria = useMemo(
    () => filasDeAuditoria(config?.bandejas || [], datosPorNombre, nombreEnte),
    [config, tramites, reportes, citas, medicamentos, nombreEnte],
  );
  const auditoriaCargando = datosIndicadores.some((datos) => datos?.cargando);
  const auditoriaError = datosIndicadores.some((datos) => datos?.error);
  const totalCerrados = datosIndicadores.reduce((total, datos, indice) => {
    const configBandeja = config?.bandejas[indice];
    return total + (datos?.registros || []).filter((registro) =>
      casoCerrado(estadoDe(registro, configBandeja?.tipo || "tramite")),
    ).length;
  }, 0);
  const impresionDisponible = !indicadoresCargando && !indicadoresError;
  const nombreEnteImpresion = {
    admin_municipal: "Municipalidad Cantonal",
    admin_salud: "Centro de Salud",
    admin_farmacia: "Farmacia Comunitaria",
  }[rol] || nombreEnte;

  function imprimir(tipo, titulo, extras = {}) {
    setPrintPayload({ tipo, titulo, emitidoEn: new Date(), ...extras });
  }

  function imprimirCierres(configBase) {
    const casos = (config?.bandejas || []).flatMap((bandeja) =>
      (datosPorNombre[bandeja.nombre]?.registros || [])
        .filter((registro) => casoCerrado(estadoDe(registro, bandeja.tipo)))
        .map((registro) => ({ config: bandeja, registro })),
    );
    imprimir("reportes", `Reportes realizados · ${configBase.label}`, { casos });
  }

  function imprimirComprobante(configCaso, registro) {
    imprimir("comprobante", `Comprobante de caso · ${nombreDe(registro, configCaso)}`, {
      config: configCaso,
      registro,
    });
  }

  async function manejarReapertura(configCaso, registro) {
    setAviso(null);
    try {
      await reabrirCaso({
        config: configCaso,
        registro,
        uid: user.uid,
        nombreEnte,
        rol,
      });
      setAviso({ texto: "Caso reabierto y registrado en la auditoría." });
    } catch (error) {
      console.error(`Error al reabrir ${configCaso.nombre}:`, error);
      setAviso({
        error: true,
        texto: error.code ? `No se pudo reabrir el caso (${error.code}).` : error.message,
      });
    }
  }

  if (!esAdmin || !config) {
    return <section className="page-container"><p role="alert">No tienes acceso a la gestión institucional.</p></section>;
  }

  return (
    <section className="page-container admin-page">
      <header className="admin-hero">
        <div>
          <span className="admin-eyebrow">{nombreEnte} · {area}</span>
          <h1>Gestión Institucional</h1>
          <p>Revisión, evidencia y seguimiento de solicitudes ciudadanas.</p>
        </div>
        <div className="admin-institution">
          <span>Ente responsable</span>
          <strong>{nombreEnte}</strong>
          <small>Área a cargo: {area}</small>
          <small>{userData?.nombre || user?.email || "Administrador"}</small>
        </div>
      </header>

      <section className="admin-metrics" aria-label="Resumen de solicitudes">
        <article className="admin-metric">
          <span>Solicitudes pendientes</span>
          <strong>{indicadoresCargando ? "…" : indicadoresError ? "—" : resumenCasos.pendientes}</strong>
        </article>
        <article className="admin-metric admin-metric-process">
          <span>Solicitudes en proceso</span>
          <strong>{indicadoresCargando ? "…" : indicadoresError ? "—" : resumenCasos.proceso}</strong>
        </article>
        <article className="admin-metric admin-metric-resolved">
          <span>Solicitudes resueltas</span>
          <strong>{indicadoresCargando ? "…" : indicadoresError ? "—" : resumenCasos.resueltos}</strong>
        </article>
      </section>

      {aviso && (
        <p className={aviso.error ? "admin-toast admin-error" : "admin-toast admin-success"} role={aviso.error ? "alert" : "status"}>
          {aviso.texto}
        </p>
      )}

      <nav className="admin-tabs" aria-label="Bandejas institucionales" role="tablist">
        {pestanas.map((opcion) => (
          <button
            key={opcion.id}
            type="button"
            role="tab"
            aria-selected={pestana === opcion.id}
            className={pestana === opcion.id ? "admin-tab is-active" : "admin-tab"}
            onClick={() => {
              setPestana(opcion.id);
              setGestion(null);
            }}
          >
            {opcion.label}
          </button>
        ))}
      </nav>

      <div className="admin-tab-content" role="tabpanel">
        {bandejaActiva && (
          <BandejaCasos
            key={bandejaActiva.nombre}
            config={bandejaActiva}
            areaEnte={area}
            datos={datosPorNombre[bandejaActiva.nombre]}
            abrir={(configCaso, registro) => setGestion({ config: configCaso, registro })}
            onReabrir={manejarReapertura}
            mensajeError={aviso?.error ? aviso.texto : ""}
            imprimirTodos={imprimirCierres}
            imprimirCaso={imprimirComprobante}
            totalCerrados={totalCerrados}
            impresionDisponible={impresionDisponible}
          />
        )}
        {pestana === "auditoria" && (
          <AuditoriaInstitucional
            filas={filasAuditoria}
            cargando={auditoriaCargando}
            error={auditoriaError}
            imprimir={(filas) => imprimir("auditoria", "Auditoría institucional", { filas })}
          />
        )}
        {pestana === "cuentas" && (
          <CuentasDelEnte rol={rol} nombreEnte={nombreEnte} uid={user.uid} />
        )}
      </div>

      {gestion && (
        <GestionCaso
          key={`${gestion.config.nombre}/${gestion.registro.id}`}
          gestion={gestion}
          uid={user.uid}
          rol={rol}
          nombreEnte={nombreEnte}
          bucket={config.bucket}
          cerrar={() => setGestion(null)}
          guardar={(texto) => {
            setGestion(null);
            setAviso({ texto });
          }}
        />
      )}
      <AdminPrintDocument payload={printPayload} nombreEnte={nombreEnteImpresion} />
    </section>
  );
}
