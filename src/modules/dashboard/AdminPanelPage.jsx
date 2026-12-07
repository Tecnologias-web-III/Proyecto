import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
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
  addDoc,
  collection,
  doc,
  deleteField,
  deleteDoc,
  getDocs,
  getDoc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  where,
} from "firebase/firestore";
import { jsPDF } from "jspdf";
import { app, db } from "../../config/firebaseConfig";
import ConfirmDialog from "../../shared/components/ConfirmDialog";
import { subirImagen } from "../../shared/utils/storageHelper";
import { historialComoArray } from "../tramites/tramitesData";
import { useAuth } from "../auth/AuthContext";
import { Search } from "lucide-react";
import {
  calcularIMC, crearIdAgendaMedica, crearReferenciaAgendaMedica, expirarCitasVencidas, fechaHoyCR,
  guardarAntropometria as registrarAntropometria, obtenerIdAgendaMedicaDeCita,
  obtenerReferenciaAgendaMedica,
  obtenerUltimaAntropometria,
} from "../nutricion/nutricionData";
import {
  gestionarReposicion, prescribirMedicamento, UNIDADES_DISPENSACION,
} from "../medicamentos/medicamentosData";

if (!db) throw new Error("Firestore no está disponible en el panel administrativo.");

const CONFIGURACION_ENTES = {
  admin_municipal: {
    area: "Infraestructura",
    bucket: "reportes",
    bandejas: [
      { id: "reportes", nombre: "reportes_infraestructura", tipo: "reporte", label: "Reportes de Infraestructura" },
      { id: "tramites", nombre: "tramites_comunidad", tipo: "tramite", label: "Trámites Comunitarios" },
    ],
  },
  admin_salud: {
    area: "Medicina General, Nutrición y Farmacia",
    bucket: "nutricion",
    bandejas: [],
  },
};
const ADMIN_CASES_PER_PAGE = 5;
const ADMIN_AUDIT_PER_PAGE = 8;
const ADMIN_STAFF_PER_PAGE = 5;
const ADMIN_CLOSED_CITATIONS_PER_PAGE = 5;
const HORAS_AGENDA = ["08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"];
const MEDICAMENTOS_CCSS_REFERENCIA = [
  "Acetaminofén",
  "Ácido acetilsalicílico",
  "Amlodipino",
  "Amoxicilina",
  "Atorvastatina",
  "Enalapril",
  "Furosemida",
  "Hidroclorotiazida",
  "Ibuprofeno",
  "Loratadina",
  "Losartán",
  "Metformina",
  "Omeprazol",
  "Salbutamol",
  "Simvastatina",
];
const TRANSICIONES_CITA_DIRECTOR = {
  pendiente: ["En Revisión", "Confirmada", "Rechazada"],
  "en revision": ["Confirmada", "Rechazada"],
  confirmada: ["Rechazada", "No asistió"],
  "atendida por especialista": ["Finalizada"],
  finalizada: [],
  rechazada: [],
  "no asistio": [],
};

let modalScrollLocks = 0;

function useModalScrollLock(open) {
  useEffect(() => {
    if (!open || typeof document === "undefined") return undefined;
    modalScrollLocks += 1;
    document.documentElement.classList.add("modal-open");
    document.body.classList.add("modal-open");
    return () => {
      modalScrollLocks = Math.max(0, modalScrollLocks - 1);
      if (modalScrollLocks === 0) {
        document.documentElement.classList.remove("modal-open");
        document.body.classList.remove("modal-open");
      }
    };
  }, [open]);
}

function useColeccion(nombre, habilitada, campo, valor) {
  const [resultado, setResultado] = useState({
    registros: [],
    cargando: habilitada,
    error: false,
  });
  const claveValor = Array.isArray(valor) ? valor.join("|") : valor;

  useEffect(() => {
    const valorVacio = Array.isArray(valor) ? valor.length === 0 : !valor;
    if (!habilitada || (campo && valorVacio)) {
      setResultado({ registros: [], cargando: false, error: false });
      return undefined;
    }

    setResultado({ registros: [], cargando: true, error: false });
    try {
      const referencia = collection(db, nombre);
      const consulta = campo && valor
        ? query(referencia, where(campo, Array.isArray(valor) ? "in" : "==", valor))
        : referencia;

      return onSnapshot(
        consulta,
        (snapshot) => {
          try {
            const documentos = Array.isArray(snapshot.docs) ? snapshot.docs : [];
            setResultado({
              registros: documentos.map((registro) => ({
                ...registro.data(),
                id: registro.id,
              })),
              cargando: false,
              error: false,
            });
          } catch (errorLectura) {
            console.error(`Error al leer ${nombre}:`, errorLectura);
            setResultado({ registros: [], cargando: false, error: true });
          }
        },
        (errorLectura) => {
          console.error(`Error al escuchar ${nombre}:`, errorLectura);
          setResultado({ registros: [], cargando: false, error: true });
        },
      );
    } catch (errorLectura) {
      console.error(`Error al preparar la lectura de ${nombre}:`, errorLectura);
      setResultado({ registros: [], cargando: false, error: true });
      return undefined;
    }
  }, [nombre, habilitada, campo, claveValor]);

  return resultado;
}

function registrosDe(resultado) {
  return Array.isArray(resultado?.registros) ? resultado.registros : [];
}

function textoDe(valor, respaldo = "") {
  return typeof valor === "string" || typeof valor === "number" ? String(valor) : respaldo;
}

function useColeccionConFiltros(nombre, habilitada, filtros) {
  const claveFiltros = JSON.stringify(filtros || []);
  const [resultado, setResultado] = useState({
    registros: [],
    cargando: habilitada,
    error: false,
  });

  useEffect(() => {
    const filtrosActivos = JSON.parse(claveFiltros);
    if (!habilitada || !filtrosActivos.length) {
      setResultado({ registros: [], cargando: false, error: false });
      return undefined;
    }

    setResultado({ registros: [], cargando: true, error: false });
    const registrosPorConsulta = new Map();
    const consultasFallidas = new Set();
    const publicarResultado = () => {
      const registros = new Map();
      registrosPorConsulta.forEach((lista) => lista.forEach((registro) => registros.set(registro.id, registro)));
      setResultado({
        registros: [...registros.values()],
        cargando: registrosPorConsulta.size + consultasFallidas.size < filtrosActivos.length,
        error: consultasFallidas.size > 0,
      });
    };
    const suscripciones = filtrosActivos.map((filtro, indice) => onSnapshot(
      query(collection(db, nombre), where(filtro.campo, "==", filtro.valor)),
      (snapshot) => {
        registrosPorConsulta.set(indice, snapshot.docs.map((registro) => ({
          ...registro.data(),
          id: registro.id,
        })));
        consultasFallidas.delete(indice);
        publicarResultado();
      },
      (error) => {
        console.error(`Error al escuchar ${nombre}:`, error);
        consultasFallidas.add(indice);
        publicarResultado();
      },
    ));

    return () => suscripciones.forEach((cancelar) => cancelar());
  }, [nombre, habilitada, claveFiltros]);

  return resultado;
}

function normalizarTexto(valor) {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function camposAgendaDisponible() {
  return {
    activo: true,
    estado: "Disponible",
    citaId: "",
    pacienteNombre: "",
    pacienteUid: "",
    actualizadoEn: new Date().toISOString(),
  };
}

function agendaActivaParaCita(cita) {
  const agendaId = obtenerIdAgendaMedicaDeCita(cita) || crearIdAgendaMedica(
    cita?.doctorAsignadoId || cita?.doctorId || cita?.especialistaId || cita?.asignadoAUid || "",
    cita?.fechaConfirmada || cita?.fechaCita || cita?.fechaDeseada || cita?.fechaAsignada || cita?.fecha || "",
    cita?.horaConfirmada || cita?.horaExacta || cita?.horaDeseada || cita?.horaAsignada || cita?.horaCita || cita?.horaDesde || "",
  );
  return agendaId ? obtenerReferenciaAgendaMedica(agendaId) : null;
}

function esTramiteMunicipal(registro) {
  const area = normalizarTexto(registro.area);
  const categoria = normalizarTexto(registro.categoria);
  return [area, categoria].some((valor) =>
    ["infraestructura", "obras", "vialidad", "municipal", "municipalidad"].some((termino) =>
      valor.includes(termino),
    ),
  );
}

function normalizarPerfilCuenta(cuenta) {
  if (!cuenta) return cuenta;
  if (normalizarTexto(cuenta.rol) === "admin_farmacia") {
    return {
      ...cuenta,
      rolOriginal: "admin_farmacia",
      rol: "admin_salud",
      nivelInstitucional: "colaborador",
      cargoArea: "Farmacia",
      activo: cuenta.activo !== false,
    };
  }
  return cuenta;
}

function esCuentaFarmacia(cuenta) {
  const perfil = normalizarPerfilCuenta(cuenta);
  return perfil?.rolOriginal === "admin_farmacia"
    || normalizarTexto(perfil?.cargoArea).includes("farmacia");
}

function esCuentaMedica(cuenta) {
  const perfil = normalizarPerfilCuenta(cuenta);
  const area = normalizarTexto(perfil?.cargoArea);
  return perfil?.rol === "admin_salud"
    && perfil?.nivelInstitucional === "colaborador"
    && !esCuentaFarmacia(perfil)
    && (area.includes("medicina") || area.includes("nutricion"));
}

function cargoVisibleDeCuenta(cuenta, rolPorDefecto = "") {
  const perfil = normalizarPerfilCuenta(cuenta);
  if (!perfil) return "";
  if (esCuentaFarmacia(perfil)) return "Farmacéutico";
  const area = normalizarTexto(perfil.cargoArea);
  if (area.includes("nutricion")) return "Nutrición Clínica";
  if (area.includes("medicina")) return "Médico General";
  if (perfil.nivelInstitucional === "colaborador") return perfil.cargoArea || "Colaborador";
  if (perfil.rol === "admin_salud" || rolPorDefecto === "admin_salud") return "Director del Centro de Salud Integral";
  return perfil.cargoArea || "Director del Ente";
}

function cargoDeUsuarioActual({ rol, esDirectorEnte, esFarmaceutico, esMedico, perfilUsuario }) {
  if (rol === "admin_salud") {
    if (esFarmaceutico) return "Farmacéutico";
    if (esMedico) {
      return normalizarTexto(perfilUsuario?.cargoArea).includes("nutricion")
        ? "Nutrición Clínica"
        : "Médico General";
    }
    if (esDirectorEnte) return "Director del Centro de Salud Integral";
  }
  return perfilUsuario?.cargoArea || (esDirectorEnte ? "Director del Ente" : "Colaborador");
}

function coincideAsignadoCuenta(registro, uid, correoUsuario = "") {
  const asignadoUid = registro?.asignadoAUid || "";
  const asignadoCorreo = normalizarTexto(registro?.asignadoACorreo);
  return asignadoUid === uid || (Boolean(correoUsuario) && asignadoCorreo === correoUsuario);
}

function estadoDe(registro, tipo) {
  const estado = registro.estado
    || registro.status
    || registro.estatus
    || (tipo === "tramite" ? "Registrada" : "Pendiente");
  return tipo === "tramite" && normalizarTexto(estado) === "registrada" ? "Pendiente" : estado;
}

function casoCerrado(estado) {
  return ["resuelta", "resuelto", "cerrada", "cerrado", "completada", "completado", "finalizada", "finalizado", "cancelada", "expirada", "rechazada", "rechazado"].includes(normalizarTexto(estado));
}

function grupoEstado(estado) {
  const normalizado = normalizarTexto(estado);
  if (casoCerrado(estado)) return "resueltos";
  if (["registrada", "pendiente", "nueva", "nuevo"].includes(normalizado)) return "pendientes";
  return "proceso";
}

function claseEstadoAdministrativo(estado) {
  const normalizado = normalizarTexto(estado);
  if (normalizado === "atendida por especialista") return "is-attended";
  if (normalizado === "confirmada") return "is-confirmed";
  if (normalizado === "en revision") return "is-review";
  if (normalizado === "rechazada") return "is-rejected";
  return `is-${grupoEstado(estado)}`;
}

function prioridadDe(registro) {
  const prioridad = normalizarTexto(registro.prioridad ?? registro.severidad);
  if (prioridad === "alta") return "Alta";
  if (prioridad === "media") return "Media";
  return "Normal";
}

function rangoPrioridad(registro) {
  const prioridad = prioridadDe(registro);
  return prioridad === "Alta" ? 0 : prioridad === "Media" ? 1 : 2;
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

function HistorialCitaAdministrativo({ cita }) {
  const movimientos = historialOrdenado(cita).filter((movimiento) =>
    movimiento.observacion || movimiento.observacionPaciente);
  if (!movimientos.length) return null;
  return (
    <div className="admin-appointment-history">
      {movimientos.map((movimiento, indice) => (
        <div className="admin-appointment-history-row" key={`${milisegundosDe(marcaTiempoDe(movimiento))}-${indice}`}>
          <strong>{movimiento.estado || "Movimiento"}</strong>
          <span>{mostrarFecha(marcaTiempoDe(movimiento))}</span>
          {movimiento.observacion && <span><strong>Nota:</strong> {movimiento.observacion}</span>}
          {movimiento.observacionPaciente && <span><strong>Mensaje:</strong> {movimiento.observacionPaciente}</span>}
        </div>
      ))}
    </div>
  );
}

function responsableDe(registro, movimiento, nombreEnte, usuariosPorClave = null) {
  const enteBase = movimiento?.enteResponsable || registro?.enteResponsable || nombreEnte || "";
  const ente = enteBase === "Centro de Salud" || enteBase === "Farmacia Comunitaria"
    ? "Centro de Salud Integral"
    : enteBase;
  const nombre = movimiento
    ? movimiento.responsableNombre || movimiento.enteResponsable || registro?.enteResponsable || nombreEnte || "Funcionario Institucional"
    : registro?.responsableNombre || registro?.enteResponsable || nombreEnte || "Funcionario Institucional";
  const correo = movimiento
    ? movimiento.responsableCorreo || ""
    : registro?.responsableCorreo || "";
  const uid = movimiento
    ? movimiento.responsableUid || ""
    : registro?.responsableUid || "";
  const doctorAsignadoNombre = movimiento?.doctorAsignadoNombre || movimiento?.doctorAsignado
    || registro?.doctorAsignadoNombre || registro?.doctorAsignado || "";
  const doctorEspecialidad = movimiento?.doctorEspecialidad || movimiento?.especialidad
    || registro?.doctorEspecialidad || registro?.especialidad || "";
  const doctorAsignadoId = movimiento?.doctorAsignadoId || registro?.doctorAsignadoId || "";
  const cuenta = usuariosPorClave
    ? usuariosPorClave.get(uid) || (correo ? usuariosPorClave.get(correo.toLocaleLowerCase()) : null)
    : null;
  let cargo = movimiento?.responsableCargo || movimiento?.responsableEspecialidad
    || (!movimiento ? registro?.responsableCargo || registro?.responsableEspecialidad : "")
    || "";
  if (!cargo && cuenta) {
    cargo = cargoVisibleDeCuenta(cuenta, cuenta.rol);
  }
  if (!cargo && doctorEspecialidad) {
    cargo = normalizarTexto(doctorEspecialidad).includes("nutricion") ? "Nutrición Clínica" : doctorEspecialidad;
  }
  if (!cargo && (movimiento?.tipoEvento === "reposicion" || normalizarTexto(movimiento?.rolEnte) === "admin_farmacia")) {
    cargo = "Farmacéutico";
  }
  return {
    nombre,
    correo,
    cargo,
    ente,
    uid,
    doctorAsignadoId,
    doctorAsignadoNombre,
    doctorEspecialidad,
    clave: uid || correo.toLocaleLowerCase() || "",
  };
}

function DatosResponsable({ datos }) {
  return (
    <div className="admin-responsible">
      <strong>{datos.nombre || datos.ente || "Funcionario Institucional"}</strong>
      {datos.correo && <span>{datos.correo}</span>}
      {datos.cargo && <span className="admin-responsible-role">{datos.cargo}</span>}
      {datos.doctorAsignadoNombre && (
        <span>
          Médico encargado: {datos.doctorAsignadoNombre}
          {datos.doctorEspecialidad ? ` · ${datos.doctorEspecialidad}` : ""}
        </span>
      )}
      {datos.ente && datos.ente !== datos.nombre && <small>{datos.ente}</small>}
    </div>
  );
}

function nombreDe(registro, config) {
  if (config.tipo === "especialista") return registro.nombre || registro.id;
  if (config.tipo === "agenda") return `${registro.fecha || "Agenda"} · ${registro.hora || ""}`.trim();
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
      { etiqueta: "Tipo de consulta", valor: registro.tipoConsulta || registro.area || "Nutrición" },
      {
        etiqueta: "Fecha deseada",
        valor: registro.fecha || registro.fechaCita || "No especificada",
      },
      {
        etiqueta: "Disponibilidad del paciente",
        valor: registro.disponibilidadPaciente
          || (registro.horaDesde && registro.horaHasta ? `De ${registro.horaDesde} a ${registro.horaHasta}` : ""),
      },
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
    return registro.creadoEn || registro.fechaHora || registro.fecha || registro.fechaCita;
  }
  return registro.creadoEn || registro.fecha || registro.fechaCita || registro.fechaHora;
}

function fechaVisibleDe(registro, config, cerrados) {
  const fecha = fechaRegistroDe(registro, config, cerrados);
  let fechaTexto = mostrarFecha(fecha);
  if (config.tipo === "cita" && typeof fecha === "string" && /^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    fechaTexto = new Intl.DateTimeFormat("es-CR", {
      dateStyle: "medium",
      timeZone: "America/Costa_Rica",
    }).format(new Date(`${fecha}T12:00:00-06:00`));
  }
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

function transicionesColaborador(estado) {
  const estadoNormalizado = normalizarTexto(estado);
  if (estadoNormalizado === "pendiente") return ["En Revisión"];
  if (estadoNormalizado === "registrada") return ["En Atención"];
  if (estadoNormalizado === "en revision") return ["En Atención"];
  if (estadoNormalizado === "en atencion") return ["Resuelta", "Cerrada"];
  return [];
}

function transicionesMunicipales(estado) {
  const estadoNormalizado = normalizarTexto(estado);
  if (["registrada", "pendiente"].includes(estadoNormalizado)) {
    return ["En Atención", "Rechazada"];
  }
  if (["en revision", "en atencion"].includes(estadoNormalizado)) {
    return ["Resuelta", "Rechazada"];
  }
  return [];
}

function MensajeColeccion({ datos, vacio }) {
  const registros = registrosDe(datos);
  if (datos?.cargando) {
    return <p className="admin-status" role="status">Cargando registros en tiempo real…</p>;
  }
  if (datos?.error) {
    return <p className="admin-status admin-error" role="alert">No se pudieron cargar los registros. Revisa los permisos de Firestore e inténtalo de nuevo.</p>;
  }
  if (!registros.length) return <p className="admin-status">{vacio}</p>;
  return null;
}

function VentanaGestion({ titulo, cerrar, children, className = "", estado }) {
  const esGestionCaso = className === "admin-case-modal";
  const esFinalizarExpediente = className === "admin-finalize-modal";
  useModalScrollLock(true);
  return (
    <div className={`admin-modal-backdrop${esGestionCaso ? " admin-case-modal-backdrop" : ""}${esFinalizarExpediente ? " admin-finalize-modal-backdrop" : ""}`} onMouseDown={cerrar}>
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
            {estado && <span className={`admin-state ${claseEstadoAdministrativo(estado)}`}>{estado}</span>}
          </div>
          {!esFinalizarExpediente && (
            <button type="button" className="admin-close" onClick={cerrar} aria-label="Cerrar">
              Cerrar
            </button>
          )}
        </div>
        {children}
      </section>
    </div>
  );
}

function crearEvento({
  estado,
  observacion,
  observacionPaciente = "",
  tipoNota = "interna",
  uid,
  nombreEnte,
  rol,
  evidenciaUrl,
  enteResponsable = nombreEnte,
  tipoEvento = "gestion",
  responsable = {},
  doctorAsignado,
  asignadoA,
}) {
  const responsableNombre = responsable.responsableNombre || nombreEnte || "Funcionario Institucional";
  const responsableCorreo = responsable.responsableCorreo || "";
  const responsableUid = responsable.responsableUid || uid || "";
  const responsableCargo = responsable.responsableCargo || "";
  const ente = responsable.enteResponsable || enteResponsable || nombreEnte;
  return {
    estado,
    observacion,
    observacionPaciente,
    tipoNota,
    autor: responsableNombre,
    responsableNombre,
    responsableCorreo,
    responsableUid,
    responsableCargo,
    enteResponsable: ente,
    rolEnte: rol,
    userId: responsableUid,
    fecha: Timestamp.now(),
    evidenciaUrl: evidenciaUrl || "",
    tipoEvento,
    doctorAsignadoId: doctorAsignado?.id || "",
    doctorAsignadoNombre: doctorAsignado?.nombre || "",
    doctorEspecialidad: doctorAsignado?.especialidad || "",
    asignadoAUid: asignadoA?.uid || "",
    asignadoANombre: asignadoA?.nombre || "",
    asignadoACorreo: asignadoA?.correo || "",
    asignadoAArea: asignadoA?.area || "",
  };
}

async function validarAsignacionEnTransaccion(transaction, {
  actual,
  asignadoA,
  uid,
  correoUsuario = "",
  rol,
  tipo = "",
  esDirectorEnte,
  esColaboradorEnte,
  esFarmaceutico = false,
  perfilUsuario = null,
}) {
  if (esColaboradorEnte) {
    if (!coincideAsignadoCuenta(actual, uid, correoUsuario)) {
      throw new Error("Solo puedes gestionar expedientes asignados a tu cuenta.");
    }
    return {
      uid: actual.asignadoAUid || uid,
      nombre: actual.asignadoANombre || perfilUsuario?.nombre || "",
      correo: actual.asignadoACorreo || correoUsuario || "",
      area: actual.asignadoAArea || perfilUsuario?.cargoArea || (esFarmaceutico ? "Farmacia" : ""),
      nivelInstitucional: "colaborador",
    };
  }
  if (!esDirectorEnte) throw new Error("No tienes permisos para gestionar este expediente.");
  if (!asignadoA?.uid) return { uid: "", nombre: "", correo: "", area: "" };

  const usuarioRef = doc(db, "usuarios", asignadoA.uid);
  const usuarioSnapshot = await transaction.get(usuarioRef);
  if (!usuarioSnapshot.exists()) throw new Error("La cuenta seleccionada ya no está disponible.");
  const perfil = normalizarPerfilCuenta(usuarioSnapshot.data());
  const mismoAsignado = actual.asignadoAUid === asignadoA.uid;
  if (perfil.rol !== rol || (!mismoAsignado && perfil.activo === false)) {
    throw new Error("Selecciona una cuenta activa del mismo ente.");
  }
  const esDirectorPropio = asignadoA.uid === uid && esDirectorEnte;
  if (perfil.nivelInstitucional !== "colaborador" && !esDirectorPropio) {
    throw new Error("Los expedientes solo pueden asignarse a colaboradores activos o al director del ente.");
  }
  if (rol === "admin_salud" && perfil.nivelInstitucional === "colaborador") {
    if (tipo === "cita" && !esCuentaMedica(perfil)) {
      throw new Error("Las citas médicas solo pueden asignarse a Medicina General o Nutrición Clínica.");
    }
    if (["medicamento", "reposicion"].includes(tipo) && !esCuentaFarmacia(perfil)) {
      throw new Error("Los expedientes de farmacia solo pueden asignarse a personal de Farmacia.");
    }
  }
  return {
    uid: asignadoA.uid,
    nombre: perfil.nombre || perfil.correo || "",
    correo: perfil.correo || "",
    area: perfil.cargoArea || (perfil.nivelInstitucional === "colaborador" ? "" : CONFIGURACION_ENTES[rol]?.area) || "",
    nivelInstitucional: perfil.nivelInstitucional || "",
  };
}

async function registrarTrazabilidadDocumento({
  coleccion,
  id,
  responsable,
  rol,
  estado,
  observacion,
  tipoEvento = "gestion",
  evidenciaUrl = "",
  doctorAsignado = null,
  asignadoAOverride,
}) {
  const referencia = doc(db, coleccion, id);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(referencia);
    if (!snapshot.exists()) throw new Error("No se encontró el registro para guardar su trazabilidad.");
    const actual = snapshot.data();
    const asignadoA = asignadoAOverride === undefined && actual.asignadoAUid
      ? {
        uid: actual.asignadoAUid,
        nombre: actual.asignadoANombre || "",
        correo: actual.asignadoACorreo || "",
        area: actual.asignadoAArea || "",
      }
      : asignadoAOverride || null;
    const entrada = crearEvento({
      estado,
      observacion,
      uid: responsable.responsableUid,
      nombreEnte: responsable.enteResponsable,
      rol,
      evidenciaUrl,
      enteResponsable: responsable.enteResponsable,
      tipoEvento,
      responsable,
      doctorAsignado,
      asignadoA,
    });
    transaction.update(referencia, {
      ...responsable,
      ...(doctorAsignado ? {
        doctorAsignadoId: doctorAsignado.id || "",
        doctorAsignadoNombre: doctorAsignado.nombre || "",
        doctorEspecialidad: doctorAsignado.especialidad || "",
      } : {}),
      ...(asignadoAOverride !== undefined ? {
        asignadoAUid: asignadoAOverride?.uid || "",
        asignadoANombre: asignadoAOverride?.nombre || "",
        asignadoACorreo: asignadoAOverride?.correo || "",
        asignadoAArea: asignadoAOverride?.area || "",
      } : {}),
      historial: [...historialComoArray(actual.historial), entrada],
      actualizadoEn: serverTimestamp(),
      ...(evidenciaUrl ? { evidenciaUrl } : {}),
    });
  });
}

async function registrarAsignacionEnDocumento({
  coleccion,
  id,
  asignadoA,
  responsable,
  rol,
  uid,
}) {
  const referencia = doc(db, coleccion, id);
  const tipo = coleccion === "solicitudes_reposicion" ? "reposicion" : coleccion === "medicamentos_usuario" ? "medicamento" : "tramite";
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(referencia);
    if (!snapshot.exists()) throw new Error("No se encontró el expediente para actualizar su asignación.");
    const actual = snapshot.data();
    const asignacion = await validarAsignacionEnTransaccion(transaction, {
      actual,
      asignadoA,
      uid,
      rol,
      tipo,
      esDirectorEnte: true,
      esColaboradorEnte: false,
    });
    const estado = estadoDe(actual, coleccion === "solicitudes_reposicion" ? "medicamento" : "tramite");
    const evento = crearEvento({
      estado,
      observacion: asignacion.uid
        ? `Expediente asignado a ${asignacion.nombre}${asignacion.area ? ` · ${asignacion.area}` : ""}.`
        : "Expediente retirado de la asignación.",
      uid,
      nombreEnte: responsable.enteResponsable,
      rol,
      responsable,
      tipoEvento: "asignacion",
      asignadoA: asignacion,
    });
    transaction.update(referencia, {
      asignadoAUid: asignacion.uid,
      asignadoANombre: asignacion.nombre,
      asignadoACorreo: asignacion.correo,
      asignadoAArea: asignacion.area,
      actualizadoEn: serverTimestamp(),
      historial: [...historialComoArray(actual.historial), evento],
    });
  });
}

async function guardarGestion({
  config,
  registro,
  estado,
  observacion,
  enteResponsable,
  indicacionesSeguimiento,
  uid,
  correoUsuario,
  nombreEnte,
  rol,
  evidenciaUrl,
  responsable,
  asignadoA,
  esDirectorEnte,
  esColaboradorEnte,
  esFarmaceutico,
  perfilUsuario,
}) {
  const notaInterna = String(observacion || "").trim();
  const mensajePaciente = String(indicacionesSeguimiento || "").trim();
  if (!notaInterna || notaInterna.length > 300 || mensajePaciente.length > 300) {
    throw new Error("Las observaciones no pueden superar 300 caracteres.");
  }
  const referencia = doc(db, config.nombre, registro.id);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(referencia);
    const actual = snapshot.data();
    const estadoActual = actual ? estadoDe(actual, config.tipo) : "";

    if (!actual || normalizarTexto(estadoActual) !== normalizarTexto(estadoDe(registro, config.tipo))) {
      throw new Error("El estado cambió mientras gestionabas el caso. Actualiza la bandeja e inténtalo de nuevo.");
    }
    const asignacion = await validarAsignacionEnTransaccion(transaction, {
      actual,
      asignadoA,
      uid,
      correoUsuario,
      rol,
      tipo: config.tipo,
      esDirectorEnte,
      esColaboradorEnte,
      esFarmaceutico,
      perfilUsuario,
    });
    const esMunicipal = rol === "admin_municipal";
    const estadoGuardado = !esMunicipal && esDirectorEnte && asignacion.uid
      ? normalizarTexto(estadoActual) === "pendiente"
        ? "En Revisión"
        : normalizarTexto(estadoActual) === "registrada"
          ? "En Atención"
          : estado
      : estado;
    const transicionesPermitidas = esMunicipal
      ? transicionesMunicipales(estadoActual)
      : esColaboradorEnte
        ? transicionesColaborador(estadoActual)
        : transicionesDisponibles(estadoActual);
    if (estadoGuardado !== estadoActual && !transicionesPermitidas.includes(estadoGuardado)) {
      throw new Error("La transición seleccionada ya no está disponible.");
    }

    const entrada = crearEvento({
      estado: estadoGuardado,
      observacion: notaInterna,
      observacionPaciente: mensajePaciente,
      tipoNota: "interna",
      uid,
      nombreEnte,
      rol,
      evidenciaUrl,
      enteResponsable,
      responsable,
      asignadoA: asignacion,
    });
    const actualizacion = {
      estado: estadoGuardado,
      enteResponsable,
      ...responsable,
      asignadoAUid: asignacion.uid,
      asignadoANombre: asignacion.nombre,
      asignadoACorreo: asignacion.correo,
      asignadoAArea: asignacion.area,
      doctorAsignadoId: actual.doctorAsignadoId || "",
      doctorAsignadoNombre: actual.doctorAsignadoNombre || "",
      observacionTecnica: notaInterna,
      observacionPaciente: mensajePaciente,
      indicacionesSeguimiento: mensajePaciente,
      actualizadoEn: serverTimestamp(),
      historial: [...historialComoArray(actual.historial), entrada],
    };

    if (evidenciaUrl) actualizacion.evidenciaUrl = evidenciaUrl;
    if (casoCerrado(estadoGuardado)) actualizacion.fechaCierre = Timestamp.now();
    transaction.update(referencia, actualizacion);
  });
}

async function guardarGestionCita({
  registro,
  estado,
  observacion,
  enteResponsable,
  indicacionesSeguimiento,
  doctorId,
  fechaAsignada,
  horaAsignada,
  evidenciaUrl,
  uid,
  correoUsuario,
  nombreEnte,
  rol,
  responsable,
  asignadoA,
  esDirectorEnte,
  esColaboradorEnte,
  perfilUsuario,
}) {
  const notaInterna = String(observacion || "").trim();
  const mensajePaciente = String(indicacionesSeguimiento || "").trim();
  if (!notaInterna || notaInterna.length > 300 || mensajePaciente.length > 300) {
    throw new Error("La observación interna es obligatoria y ninguna nota puede superar 300 caracteres.");
  }

  let doctorVinculadoPre = null;
  if (asignadoA?.uid) {
    const especialistasSnap = await getDocs(query(
      collection(db, "cuerpo_medico"),
      where("usuarioUid", "==", asignadoA.uid),
    ));
    doctorVinculadoPre = especialistasSnap.docs.find((documento) => documento.data().activo === true) || null;
  }

  const referencia = doc(db, "citas_nutricionales", registro.id);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(referencia);
    const actual = snapshot.exists() ? snapshot.data() : null;
    const estadoActual = actual?.estado || "Pendiente";
    const transicionesCita = TRANSICIONES_CITA_DIRECTOR[normalizarTexto(estadoActual)] || [];
    if (!actual || estadoActual !== estadoDe(registro, "cita")) {
      throw new Error("La solicitud cambió mientras la gestionabas. Actualiza la bandeja.");
    }
    const asignacion = await validarAsignacionEnTransaccion(transaction, {
      actual,
      asignadoA,
      uid,
      correoUsuario,
      rol,
      tipo: "cita",
      esDirectorEnte,
      esColaboradorEnte,
      perfilUsuario,
    });
    if (actual.estado === "Pendiente" && Number(actual.expiraEn) > 0 && Number(actual.expiraEn) <= Date.now()) {
      throw new Error("La solicitud venció y ya no se puede gestionar.");
    }
    const estadoGuardado = estado;
    if (estadoGuardado !== estadoActual && !transicionesCita.includes(estadoGuardado)) {
      throw new Error("La cita debe avanzar directamente de Pendiente a Confirmada.");
    }

    let doctor = null;
    let doctorAsignadoId = actual.doctorAsignadoId || "";
    let crearEspecialistaRef = null;
    let agendaDestino = null;
    let agendaAnterior = null;
    let fechaDeAtencion = "";
    let horaDeAtencion = "";
    const requiereEspecialista = estadoGuardado === "Confirmada";
    if (requiereEspecialista) {
      doctorAsignadoId = String(doctorId || doctorVinculadoPre?.id || actual.doctorAsignadoId || "").trim();
      if (!doctorAsignadoId && asignacion.nivelInstitucional === "colaborador" && asignacion.uid) {
        doctorAsignadoId = asignacion.uid;
      }
      if (!doctorAsignadoId) {
        throw new Error("Selecciona un especialista activo para gestionar esta cita.");
      }
      const doctorRef = doc(db, "cuerpo_medico", doctorAsignadoId);
      const doctorSnapshot = await transaction.get(doctorRef);
      if (doctorSnapshot.exists()) {
        const doctorPreviamenteAsignado = actual.doctorAsignadoId === doctorAsignadoId
          || (!actual.doctorAsignadoId && actual.doctorAsignado
            && actual.doctorAsignado === doctorSnapshot.data().nombre);
        if (doctorSnapshot.data().activo !== true) {
          throw new Error("El especialista seleccionado ya no está activo.");
        }
        if (asignacion.nivelInstitucional === "colaborador"
          && doctorSnapshot.data().usuarioUid
          && doctorSnapshot.data().usuarioUid !== asignacion.uid) {
          throw new Error("La cita debe quedar a cargo del especialista vinculado a la cuenta asignada.");
        }
        doctor = doctorSnapshot.data();
      } else if (asignacion.uid) {
        doctor = {
          usuarioUid: asignacion.uid,
          correo: asignacion.correo,
          nombre: asignacion.nombre,
          especialidad: normalizarTexto(asignacion.area).includes("nutricion") ? "Nutrición" : "Medicina General",
          cargoArea: asignacion.area || "Medicina General",
          codigoProfesional: `MED-${asignacion.uid.slice(0, 6).toUpperCase()}`,
          activo: true,
        };
        crearEspecialistaRef = doctorRef;
      } else {
        throw new Error("El especialista seleccionado ya no está activo.");
      }
      fechaDeAtencion = String(fechaAsignada || actual.fechaAsignada || actual.fecha || actual.fechaCita || "").trim();
      horaDeAtencion = String(horaAsignada || actual.horaAsignada || "").trim();
      const [anio, mes, dia] = fechaDeAtencion.split("-").map(Number);
      const fechaInterpretada = new Date(Date.UTC(anio, mes - 1, dia));
      const fechaValida = /^\d{4}-\d{2}-\d{2}$/.test(fechaDeAtencion)
        && fechaInterpretada.getUTCFullYear() === anio
        && fechaInterpretada.getUTCMonth() === mes - 1
        && fechaInterpretada.getUTCDate() === dia;
      if (!fechaValida || fechaDeAtencion < fechaHoyCR() || !HORAS_AGENDA.includes(horaDeAtencion)) {
        throw new Error("Selecciona una fecha válida y una hora exacta entre 08:00 y 16:00.");
      }

      const agendaId = crearIdAgendaMedica(doctorAsignadoId, fechaDeAtencion, horaDeAtencion);
      if (!db || !agendaId) throw new Error("Se requieren Firestore, doctor, fecha y hora para asignar el turno.");
      const { turnoRef: agendaRef } = crearReferenciaAgendaMedica(doctorAsignadoId, fechaDeAtencion, horaDeAtencion);
      const consultasCitas = ["fechaConfirmada", "fechaAsignada", "fechaCita", "fecha"].map((campo) =>
        query(collection(db, "citas_nutricionales"), where(campo, "==", fechaDeAtencion)),
      );
      const agendaConsulta = query(collection(db, "agenda_medica"), where("fecha", "==", fechaDeAtencion));
      const [agendaSnapshot, agendaFechaSnapshot, ...citasSnapshots] = await Promise.all([
        transaction.get(agendaRef),
        getDocs(agendaConsulta),
        ...consultasCitas.map((consulta) => getDocs(consulta)),
      ]);
      if (!agendaSnapshot.exists()) {
        throw new Error("El doctor no tiene un turno habilitado para esa fecha y hora.");
      }
      const agendaActual = { id: agendaSnapshot.id, ...agendaSnapshot.data() };
      const agendaConfirmadaParaCita = normalizarTexto(agendaActual.estado) === "confirmada"
        && agendaActual.citaId === registro.id;
      if (agendaActual.activo === false
        || (normalizarTexto(agendaActual.estado) !== "disponible" && !agendaConfirmadaParaCita)
        || agendaActual.doctorId !== doctorAsignadoId
        || agendaActual.fecha !== fechaDeAtencion
        || agendaActual.hora !== horaDeAtencion
        || !agendaActual.consultorio) {
        throw new Error("El turno médico ya no está disponible.");
      }
      const citasPorId = new Map();
      citasSnapshots.forEach((citasSnapshot) => citasSnapshot.docs.forEach((citaSnapshot) => {
        citasPorId.set(citaSnapshot.id, { id: citaSnapshot.id, ...citaSnapshot.data() });
      }));
      const citasActivas = [...citasPorId.values()].filter((cita) =>
        cita.id !== registro.id
        && cita.estado === "Confirmada"
        && (cita.fechaConfirmada || cita.fechaAsignada || cita.fechaCita || cita.fecha) === fechaDeAtencion
        && (cita.horaConfirmada || cita.horaAsignada || cita.horaCita) === horaDeAtencion,
      );
      if (citasActivas.some((cita) =>
        [cita.doctorId, cita.doctorAsignadoId, cita.especialistaId, cita.asignadoAUid].includes(doctorAsignadoId)
        || (agendaActual.consultorio && cita.consultorio === agendaActual.consultorio),
      )) {
        throw new Error("El especialista o consultorio ya tiene una cita activa en esa fecha y hora.");
      }
      const asignacionDuplicada = agendaFechaSnapshot.docs.some((documento) => {
        const turno = documento.data();
        return documento.id !== agendaId
          && turno.activo !== false
          && turno.hora === horaDeAtencion
          && (turno.doctorId === doctorAsignadoId
            || (agendaActual.consultorio && turno.consultorio === agendaActual.consultorio));
      });
      if (asignacionDuplicada) {
        throw new Error("El doctor o consultorio ya tiene otro turno asignado en esa fecha y hora.");
      }
      agendaDestino = {
        id: agendaId,
        ref: agendaRef,
        existe: agendaSnapshot.exists(),
        consultorio: agendaActual.consultorio || "",
        especialidad: agendaActual.especialidad || doctor.especialidad || "",
      };

      const agendaAnteriorId = obtenerIdAgendaMedicaDeCita(actual);
      if (agendaAnteriorId && agendaAnteriorId !== agendaId) {
        const agendaAnteriorRef = obtenerReferenciaAgendaMedica(agendaAnteriorId);
        const agendaAnteriorSnapshot = await transaction.get(agendaAnteriorRef);
        if (agendaAnteriorSnapshot.exists()) {
          agendaAnterior = { ref: agendaAnteriorRef, datos: agendaAnteriorSnapshot.data() };
        }
      }
    }
    if (!requiereEspecialista) {
      const agendaAnteriorId = obtenerIdAgendaMedicaDeCita(actual);
      if (agendaAnteriorId) {
        const agendaAnteriorRef = obtenerReferenciaAgendaMedica(agendaAnteriorId);
        const agendaAnteriorSnapshot = await transaction.get(agendaAnteriorRef);
        if (agendaAnteriorSnapshot.exists()) {
          agendaAnterior = { ref: agendaAnteriorRef, datos: agendaAnteriorSnapshot.data() };
        }
      }
    }

    if (crearEspecialistaRef && doctor) {
      transaction.set(crearEspecialistaRef, {
        ...doctor,
        creadoEn: serverTimestamp(),
      }, { merge: true });
    }
    if (agendaDestino) {
      transaction.set(agendaDestino.ref, {
        activo: true,
        doctorId: doctorAsignadoId,
        doctorNombre: doctor.nombre || "",
        especialidad: agendaDestino.especialidad,
        consultorio: agendaDestino.consultorio,
        fecha: fechaDeAtencion,
        hora: horaDeAtencion,
        estado: "Confirmada",
        citaId: registro.id,
        pacienteUid: actual.usuarioId || actual.userId || "",
        pacienteNombre: actual.usuarioNombre || actual.nombrePaciente || actual.pacienteNombre || "",
        actualizadoEn: new Date().toISOString(),
        ...(!agendaDestino.existe ? { creadoEn: serverTimestamp() } : {}),
      }, { merge: true });
    }
    if (agendaAnterior) {
      transaction.set(agendaAnterior.ref, camposAgendaDisponible(), { merge: true });
    }

    const entrada = {
      ...crearEvento({
        estado: estadoGuardado,
        observacion: notaInterna,
        observacionPaciente: mensajePaciente,
        tipoNota: "interna",
        uid,
        nombreEnte,
        rol,
        evidenciaUrl,
        enteResponsable,
        responsable,
        asignadoA: asignacion,
        doctorAsignado: doctor ? {
          id: doctorAsignadoId,
          nombre: doctor.nombre,
          especialidad: doctor.especialidad,
        } : null,
      }),
      ...(agendaDestino ? { fechaAsignada: fechaDeAtencion, horaAsignada: horaDeAtencion } : {}),
    };
    const actualizacion = {
      estado: estadoGuardado,
      enteResponsable,
      ...responsable,
      asignadoAUid: asignacion.uid,
      asignadoANombre: asignacion.nombre,
      asignadoACorreo: asignacion.correo,
      asignadoAArea: asignacion.area,
      doctorAsignadoId: doctor ? doctorAsignadoId : actual.doctorAsignadoId || "",
      doctorAsignadoNombre: doctor ? doctor.nombre : actual.doctorAsignadoNombre || "",
      observacionTecnica: notaInterna,
      observacionPaciente: mensajePaciente,
      indicacionesSeguimiento: mensajePaciente,
      actualizadoEn: serverTimestamp(),
      historial: [...historialComoArray(actual.historial), entrada],
    };
    if (doctor) {
      actualizacion.doctorId = doctorAsignadoId;
      actualizacion.doctorNombre = doctor.nombre || "";
      actualizacion.especialistaId = doctorAsignadoId;
      actualizacion.especialistaNombre = doctor.nombre || "";
      actualizacion.doctorAsignado = doctor.nombre;
      actualizacion.doctorEspecialidad = doctor.especialidad;
      actualizacion.nombreEspecialista = doctor.nombre;
      actualizacion.especialidad = doctor.especialidad;
      actualizacion.fechaConfirmada = fechaDeAtencion;
      actualizacion.fechaAsignada = fechaDeAtencion;
      actualizacion.horaConfirmada = horaDeAtencion;
      actualizacion.horaAsignada = horaDeAtencion;
      actualizacion.horaCita = horaDeAtencion;
      actualizacion.consultorio = agendaDestino?.consultorio || actual.consultorio || "";
      actualizacion.turnoMedicoId = agendaDestino?.id || "";
      actualizacion.agendaMedicaId = agendaDestino.id;
    }
    if (evidenciaUrl) actualizacion.evidenciaUrl = evidenciaUrl;
    transaction.update(referencia, actualizacion);
  });
}

async function reabrirCaso({
  config, registro, uid, correoUsuario, nombreEnte, rol, responsable, esDirectorEnte, esColaboradorEnte,
}) {
  const referencia = doc(db, config.nombre, registro.id);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(referencia);
    const actual = snapshot.data();
    const estadoActual = actual ? estadoDe(actual, config.tipo) : "";
    if (!actual || !casoCerrado(estadoActual)) {
      throw new Error("El caso ya no está cerrado. Actualiza la bandeja.");
    }
    if (esColaboradorEnte && !coincideAsignadoCuenta(actual, uid, correoUsuario)) {
      throw new Error("Solo puedes reabrir expedientes asignados a tu cuenta.");
    }
    if (!esDirectorEnte && !esColaboradorEnte) {
      throw new Error("No tienes permisos para reabrir este expediente.");
    }

    const estado = rol === "admin_municipal"
      ? "En Atención"
      : normalizarTexto(estadoActual).startsWith("resuelt")
        ? "En Revisión"
        : "En Atención";
    const observacion = `Caso reabierto por ${responsable.responsableNombre} (${responsable.responsableCorreo || "sin correo"}).`;
    const entrada = crearEvento({
      estado,
      observacion,
      uid,
      nombreEnte,
      rol,
      evidenciaUrl: actual.evidenciaUrl || "",
      enteResponsable: nombreEnte,
      tipoEvento: "reapertura",
      responsable,
      asignadoA: actual.asignadoAUid ? {
        uid: actual.asignadoAUid,
        nombre: actual.asignadoANombre || "",
        correo: actual.asignadoACorreo || "",
        area: actual.asignadoAArea || "",
      } : null,
    });
    transaction.update(referencia, {
      estado,
      enteResponsable: nombreEnte,
      ...responsable,
      actualizadoEn: serverTimestamp(),
      fechaCierre: null,
      fechaReapertura: Timestamp.now(),
      historial: [...historialComoArray(actual.historial), entrada],
    });
  });
}

function GestionCaso({
  gestion, uid, correoUsuario = "", rol, nombreEnte, responsable, perfilUsuario, bucket, especialistas = [], citasProgramadas = [],
  esDirectorEnte, esColaboradorEnte, esMedico = false, esFarmaceutico = false, guardar, cerrar,
}) {
  const { config, registro } = gestion;
  const isMunicipal = rol === "admin_municipal";
  const estadoActual = estadoDe(registro, config.tipo);
  const opciones = config.tipo === "cita"
    ? (TRANSICIONES_CITA_DIRECTOR[normalizarTexto(estadoActual)] || [])
    : isMunicipal
      ? transicionesMunicipales(estadoActual)
      : esColaboradorEnte
        ? transicionesColaborador(estadoActual)
        : transicionesDisponibles(estadoActual);
  const evidencia = evidenciaCiudadanaDe(registro);
  const especialistasActivos = especialistas.filter((especialista) =>
    especialista.activo === true
    && !normalizarTexto(especialista.especialidad).includes("farmacia")
    && (!esColaboradorEnte || especialista.usuarioUid === uid),
  );
  const especialistaAsignado = especialistas.find((especialista) =>
    especialista.id === registro.doctorAsignadoId
    || (!registro.doctorAsignadoId && especialista.nombre === registro.doctorAsignado),
  );
  const observacionesAnteriores = historialOrdenado(registro)
    .slice()
    .reverse()
    .filter((entrada) => String(entrada.observacion || "").trim() || String(entrada.observacionPaciente || "").trim());
  const colaboradores = useColeccion(
    "usuarios",
    esDirectorEnte,
    "rol",
    rol === "admin_salud" ? ["admin_salud", "admin_farmacia"] : rol,
  );
  const colaboradoresNormalizados = colaboradores.registros.map(normalizarPerfilCuenta);
  const colaboradoresPermitidos = colaboradoresNormalizados.filter((cuenta) => {
    const activoOPrevio = cuenta.activo !== false || cuenta.id === registro.asignadoAUid;
    if (!activoOPrevio) return false;
    if (cuenta.nivelInstitucional !== "colaborador") return false;
    if (rol !== "admin_salud") return true;
    if (config.tipo === "cita") return esCuentaMedica(cuenta);
    if (config.tipo === "medicamento") return esCuentaFarmacia(cuenta);
    if (config.tipo === "tramite" && normalizarTexto(registro.area) === "farmacia") {
      return esCuentaFarmacia(cuenta);
    }
    return true;
  });
  const [archivo, setArchivo] = useState(null);
  const [vistaPreviaArchivo, setVistaPreviaArchivo] = useState("");
  const especialistaVinculado = especialistas.find((especialista) =>
    especialista.usuarioUid === uid && especialista.activo === true,
  );
  const opcionesEspecialistasCita = useMemo(() => {
    const lista = [];
    const uidsVistos = new Set();
    const idsEspecialistaVistos = new Set();
    colaboradoresPermitidos.forEach((cuenta) => {
      const vinculado = especialistasActivos.find((item) => item.usuarioUid === cuenta.id);
      if (vinculado) {
        idsEspecialistaVistos.add(vinculado.id);
        uidsVistos.add(cuenta.id);
        lista.push({
          valor: `especialista:${vinculado.id}`,
          etiqueta: `${cuenta.nombre || vinculado.nombre} · ${cuenta.cargoArea || vinculado.especialidad}`,
          doctorId: vinculado.id,
          usuarioUid: cuenta.id,
        });
      } else {
        uidsVistos.add(cuenta.id);
        lista.push({
          valor: `colaborador:${cuenta.id}`,
          etiqueta: `${cuenta.nombre || cuenta.correo} · ${cuenta.cargoArea || "Medicina General"}`,
          doctorId: cuenta.id,
          usuarioUid: cuenta.id,
        });
      }
    });
    especialistasActivos.forEach((especialista) => {
      if (idsEspecialistaVistos.has(especialista.id)) return;
      if (especialista.usuarioUid && uidsVistos.has(especialista.usuarioUid)) return;
      if (!especialista.usuarioUid) {
        lista.push({
          valor: `especialista:${especialista.id}`,
          etiqueta: `${especialista.nombre} · ${especialista.especialidad}`,
          doctorId: especialista.id,
          usuarioUid: "",
        });
      }
    });
    return lista;
  }, [colaboradoresPermitidos, especialistasActivos]);

  const especialistasParaMedicion = especialistasActivos.length
    ? especialistasActivos
    : (esMedico || esDirectorEnte)
      ? [{
        id: registro.doctorAsignadoId || uid,
        nombre: registro.doctorAsignadoNombre || perfilUsuario?.nombre || responsable.responsableNombre,
        especialidad: registro.doctorEspecialidad || perfilUsuario?.cargoArea || "Medicina General",
      }]
      : [];
  const [doctorId, setDoctorId] = useState(
    registro.doctorAsignadoId || especialistaAsignado?.id
      || (esColaboradorEnte ? especialistaVinculado?.id || uid : ""),
  );
  const [profesionalSeleccionado, setProfesionalSeleccionado] = useState(
    registro.doctorAsignadoId
      ? `especialista:${registro.doctorAsignadoId}`
      : registro.asignadoAUid
        ? registro.asignadoAUid === uid && especialistaVinculado
          ? `especialista:${especialistaVinculado.id}`
          : `colaborador:${registro.asignadoAUid}`
        : esColaboradorEnte ? `colaborador:${uid}` : "",
  );
  const [estadoSeleccionado, setEstadoSeleccionado] = useState(estadoActual);
  const [asignadoAUid, setAsignadoAUid] = useState(
    registro.asignadoAUid || (esColaboradorEnte ? uid : ""),
  );
  const [fechaAsignada, setFechaAsignada] = useState(
    registro.fechaConfirmada || registro.fechaAsignada || registro.fecha || registro.fechaCita || fechaHoyCR(),
  );
  const [horaAsignada, setHoraAsignada] = useState(registro.horaConfirmada || registro.horaAsignada || registro.horaCita || "");
  const [observacion, setObservacion] = useState("");
  const [indicaciones, setIndicaciones] = useState("");
  const [pesoInput, setPesoInput] = useState("");
  const [estaturaInput, setEstaturaInput] = useState("");
  const [guardandoMedicion, setGuardandoMedicion] = useState(false);
  const [avisoMedicion, setAvisoMedicion] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!archivo) {
      setVistaPreviaArchivo("");
      return undefined;
    }
    const url = URL.createObjectURL(archivo);
    setVistaPreviaArchivo(url);
    return () => URL.revokeObjectURL(url);
  }, [archivo]);

  const cerrarModal = () => {
    if (!guardando) cerrar();
  };

  const imcCalculado = calcularIMC(pesoInput, estaturaInput);
  const puedeRegistrarAntropometria = config.tipo === "cita"
    && estadoActual === "Confirmada"
    && esMedico
    && coincideAsignadoCuenta(registro, uid, correoUsuario);

  async function enviar(event) {
    event.preventDefault();
    if (guardando) return;
    setError("");

    const isMunicipal = rol === "admin_municipal";
    const isSalud = rol === "admin_salud";
    const datos = new FormData(event.currentTarget);
    const estado = String(datos.get("estado") || estadoActual);
    const notaInterna = observacion.trim() || (
      config.tipo === "cita"
        ? estado === "En Revisión"
          ? "Caso escalado a revisión institucional."
          : estado === "Confirmada"
            ? "Cita confirmada con especialista asignado."
            : "Gestión institucional registrada."
        : ""
    );
    const enteResponsable = responsable.enteResponsable;
    const mensajePaciente = indicaciones.trim();
    const doctorAsignadoId = doctorId;
    const colaboradorAsignado = colaboradoresNormalizados.find((colaborador) => colaborador.id === asignadoAUid);
    const asignadoA = esColaboradorEnte
      ? {
        uid,
        nombre: perfilUsuario?.nombre || responsable.responsableNombre,
        correo: perfilUsuario?.correo || responsable.responsableCorreo,
        area: perfilUsuario?.cargoArea || (esFarmaceutico ? "Farmacia" : ""),
      }
      : colaboradorAsignado
        ? {
          uid: colaboradorAsignado.id,
          nombre: colaboradorAsignado.nombre || colaboradorAsignado.correo || "",
          correo: colaboradorAsignado.correo || "",
          area: colaboradorAsignado.cargoArea || "",
        }
        : asignadoAUid === uid
          ? {
            uid,
            nombre: perfilUsuario?.nombre || responsable.responsableNombre,
            correo: perfilUsuario?.correo || responsable.responsableCorreo,
            area: perfilUsuario?.cargoArea || CONFIGURACION_ENTES[rol]?.area || "",
          }
          : asignadoAUid === registro.asignadoAUid && registro.asignadoAUid
            ? {
              uid: registro.asignadoAUid,
              nombre: registro.asignadoANombre || "",
              correo: registro.asignadoACorreo || "",
              area: registro.asignadoAArea || "",
            }
            : null;
    if (!notaInterna || notaInterna.length > 300 || mensajePaciente.length > 300 || !enteResponsable) {
      setError("Completa la observación técnica interna y respeta el límite de 300 caracteres en ambas notas.");
      return;
    }
    if (isSalud && config.tipo === "cita" && estado === "Confirmada") {
      const [anio, mes, dia] = fechaAsignada.split("-").map(Number);
      const fechaInterpretada = new Date(Date.UTC(anio, mes - 1, dia));
      const fechaValida = /^\d{4}-\d{2}-\d{2}$/.test(fechaAsignada)
        && fechaInterpretada.getUTCFullYear() === anio
        && fechaInterpretada.getUTCMonth() === mes - 1
        && fechaInterpretada.getUTCDate() === dia;
      if (!doctorAsignadoId || !fechaValida || fechaAsignada < fechaHoyCR()
        || !HORAS_AGENDA.includes(horaAsignada)) {
        setError("Selecciona un especialista activo, una fecha válida y una hora exacta entre 08:00 y 16:00.");
        return;
      }
      const traslape = citasProgramadas.some((cita) =>
        cita.id !== registro.id
        && cita.doctorAsignadoId === doctorAsignadoId
        && cita.estado === "Confirmada"
        && (cita.fechaAsignada || cita.fechaCita || cita.fecha) === fechaAsignada
        && (cita.horaAsignada || cita.horaCita) === horaAsignada,
      );
      if (traslape) {
        setError("El especialista ya tiene otra cita activa en esa fecha y hora. Selecciona otro horario.");
        return;
      }
    }

    setGuardando(true);
    setError("");
    let guardado = false;
    try {
      const evidenciaUrl = archivo ? await subirImagen(archivo, bucket) : "";
      const datosGestion = {
        config,
        registro,
        estado,
        observacion: notaInterna,
        enteResponsable,
        indicacionesSeguimiento: mensajePaciente,
        uid,
        correoUsuario,
        nombreEnte,
        rol,
        evidenciaUrl,
        responsable,
        asignadoA,
        esDirectorEnte,
        esColaboradorEnte,
        esFarmaceutico,
        perfilUsuario,
      };
      if (isMunicipal) {
        await guardarGestion(datosGestion);
      } else if (isSalud && config.tipo === "cita") {
        await guardarGestionCita({
          ...datosGestion,
          doctorId: doctorAsignadoId,
          fechaAsignada,
          horaAsignada,
        });
      } else {
        await guardarGestion(datosGestion);
      }
      guardado = true;
    } catch (errorGuardar) {
      console.error(`Error al guardar ${config.nombre}:`, errorGuardar);
      setError(errorGuardar.code
        ? `No se pudo guardar el caso (${errorGuardar.code}).`
        : errorGuardar.message || "No se pudo guardar el caso.");
    } finally {
      setGuardando(false);
    }
    if (guardado) {
      if (config.tipo === "cita") guardar(`Cita actualizada a ${estado}.`);
      else guardar("Cambios guardados.");
    }
  }

  async function registrarMedicion(event) {
    event.preventDefault();
    const pacienteId = registro.userId || registro.usuarioId;
    if (guardandoMedicion || !pacienteId || !puedeRegistrarAntropometria) return;
    const datos = new FormData(event.currentTarget);
    const doctorRegistroId = String(datos.get("doctorRegistro") || "");
    const doctorRegistro = especialistasParaMedicion.find((item) => item.id === doctorRegistroId);
    if (!doctorRegistro) {
      setAvisoMedicion("Selecciona un especialista activo.");
      return;
    }
    setGuardandoMedicion(true);
    setAvisoMedicion("");
    try {
      const medicionId = await registrarAntropometria({
        userId: pacienteId,
        peso: pesoInput,
        estaturaCm: estaturaInput,
        registradoPor: responsable.responsableNombre,
        registradoPorUid: uid,
        esDirectorEnte,
        doctorAsignado: doctorRegistro.nombre,
        doctorAsignadoNombre: doctorRegistro.nombre,
        doctorAsignadoId: doctorRegistro.id,
        citaId: registro.id,
      });
      await registrarTrazabilidadDocumento({
        coleccion: "control_antropometrico",
        id: medicionId,
        responsable,
        rol,
        estado: "Medición antropométrica registrada",
        observacion: `Medición registrada por ${doctorRegistro.nombre} (Peso: ${pesoInput} kg, Estatura: ${estaturaInput} cm).`,
        tipoEvento: "antropometria",
        doctorAsignado: doctorRegistro,
      });
      await registrarTrazabilidadDocumento({
        coleccion: "citas_nutricionales",
        id: registro.id,
        responsable,
        rol,
        estado: "Medición antropométrica registrada",
        observacion: `Medición antropométrica registrada por ${doctorRegistro.nombre}.`,
        tipoEvento: "antropometria",
        doctorAsignado: doctorRegistro,
      });
      setAvisoMedicion("Registro antropométrico guardado en el historial del paciente.");
      setPesoInput("");
      setEstaturaInput("");
    } catch (errorMedicion) {
      setAvisoMedicion(errorMedicion.message || "No se pudo guardar la medición.");
    } finally {
      setGuardandoMedicion(false);
    }
  }

  const etiquetaAsignacion = config.tipo === "medicamento"
    ? "Farmacéutico asignado"
    : rol === "admin_salud" && normalizarTexto(registro.area) === "farmacia"
      ? "Farmacéutico asignado"
      : "Colaborador asignado";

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
            <div><dt>Área</dt><dd>{registro.area || config.area || CONFIGURACION_ENTES[rol]?.area || nombreEnte || "Área institucional"}</dd></div>
            <div><dt>Prioridad</dt><dd><span className={`admin-priority is-${normalizarTexto(prioridadDe(registro)).replace(/\s/g, "-")}`}>{prioridadDe(registro)}</span></dd></div>
            <div><dt>Estado actual</dt><dd>{estadoActual}</dd></div>
            <div><dt>Fecha de registro</dt><dd>{mostrarFecha(registro.creadoEn || registro.fecha || registro.fechaCita)}</dd></div>
            {config.tipo === "cita" && (
              <>
                <div><dt>Fecha deseada</dt><dd>{registro.fecha || registro.fechaCita || "—"}</dd></div>
                <div><dt>Disponibilidad del paciente</dt><dd>{registro.disponibilidadPaciente || `De ${registro.horaDesde || "—"} a ${registro.horaHasta || "—"}`}</dd></div>
                <div><dt>Tipo de consulta</dt><dd>{registro.tipoConsulta || registro.area || "Nutrición"}</dd></div>
              </>
            )}
          </dl>
          <div className="admin-report-description">
            <h4>{config.tipo === "cita" ? "Motivo de consulta" : "Descripción del reporte"}</h4>
            <p className="admin-record-description">
              {registro.motivo || registro.descripcion || registro.titulo || nombreDe(registro, config)}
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
            <h4>{isMunicipal ? "Historial interno y respuestas al ciudadano" : "Historial interno y mensajes al paciente"}</h4>
              <ol>
                {observacionesAnteriores.map((entrada, indice) => {
                  const responsableMovimiento = responsableDe(registro, entrada, nombreEnte);
                  return (
                    <li key={`${milisegundosDe(marcaTiempoDe(entrada))}-${indice}`}>
                      <strong>{entrada.estado || "Observación"}</strong>
                      <span>
                        Por {responsableMovimiento.nombre}
                        {responsableMovimiento.correo ? ` (${responsableMovimiento.correo})` : ""}
                        {responsableMovimiento.cargo ? ` · ${responsableMovimiento.cargo}` : ""}
                        {!isMunicipal && responsableMovimiento.doctorAsignadoNombre
                          ? ` · Médico encargado: ${responsableMovimiento.doctorAsignadoNombre}${responsableMovimiento.doctorEspecialidad ? ` · ${responsableMovimiento.doctorEspecialidad}` : ""}`
                          : ""}
                        {responsableMovimiento.ente ? ` · ${responsableMovimiento.ente}` : ""}
                        {" · "}{mostrarFecha(marcaTiempoDe(entrada))}
                      </span>
                      {entrada.observacion && (
                        <p>
                          <b>Nota interna:</b> {entrada.observacion}
                        </p>
                      )}
                      {entrada.observacionPaciente && (
                        <p>
                          <b>{isMunicipal ? "Respuesta al ciudadano:" : "Mensaje al paciente:"}</b> {entrada.observacionPaciente}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>
          )}
          {puedeRegistrarAntropometria && (
            <section className="admin-clinical-record">
              <h3>Control Antropométrico en Consulta</h3>
              <p>Registra peso y estatura durante la consulta clínica confirmada. El paciente solo puede consultar este historial.</p>
              {avisoMedicion && <p className="admin-status" role="status">{avisoMedicion}</p>}
              <form className="admin-form" onSubmit={registrarMedicion}>
                <div className="admin-appointment-assignment">
                  <label>Peso (kg)
                    <input
                      name="peso"
                      type="text"
                      inputMode="decimal"
                      value={pesoInput}
                      onChange={(event) => setPesoInput(event.target.value)}
                      required
                    />
                  </label>
                  <label>Estatura (cm o m)
                    <input
                      name="estaturaCm"
                      type="text"
                      inputMode="decimal"
                      value={estaturaInput}
                      onChange={(event) => setEstaturaInput(event.target.value)}
                      required
                    />
                  </label>
                </div>
                {imcCalculado && (
                  <div className="admin-imc-preview" role="status">
                    <span>IMC calculado automáticamente</span>
                    <strong>{imcCalculado.imc} · {imcCalculado.categoria}</strong>
                  </div>
                )}
                <label>Especialista que registra
                  <select name="doctorRegistro" required defaultValue={doctorId || especialistasParaMedicion[0]?.id || ""}>
                    <option value="" disabled>Seleccionar especialista activo</option>
                    {especialistasParaMedicion.map((especialista) => (
                      <option key={especialista.id} value={especialista.id}>{especialista.nombre} · {especialista.especialidad}</option>
                    ))}
                  </select>
                </label>
                <button type="submit" className="admin-action-button" disabled={guardandoMedicion || !especialistasParaMedicion.length}>
                  {guardandoMedicion ? "Guardando medición…" : "Registrar peso, estatura e IMC"}
                </button>
              </form>
            </section>
          )}
        </section>

        <section className="admin-case-resolution">
          <h3>Resolución institucional</h3>
          <form id="admin-case-resolution-form" className="admin-form" onSubmit={enviar}>
            <label>
              Siguiente estado permitido
              <select name="estado" value={estadoSeleccionado} onChange={(event) => {
                if (event.target.value !== estadoSeleccionado) {
                  setObservacion("");
                  setIndicaciones("");
                }
                setEstadoSeleccionado(event.target.value);
              }} required>
                <option value={estadoActual}>{estadoActual}</option>
                {opciones.map((opcion) => <option key={opcion} value={opcion}>{opcion}</option>)}
              </select>
            </label>
            {esColaboradorEnte ? (
              <div className="admin-assigned-readonly">
                <span>Responsable de atención</span>
                <strong>
                  Atendido por: {perfilUsuario?.nombre || responsable.responsableNombre} · {perfilUsuario?.cargoArea || (isMunicipal ? "Personal municipal" : esFarmaceutico ? "Farmacia" : "Medicina General / Nutrición")}
                </strong>
              </div>
            ) : config.tipo === "cita" ? (
              <label>
                Especialista asignado
                <select
                  value={profesionalSeleccionado}
                  onChange={(event) => {
                    const seleccionado = event.target.value;
                    setProfesionalSeleccionado(seleccionado);
                    const opcion = opcionesEspecialistasCita.find((item) => item.valor === seleccionado);
                    setDoctorId(opcion?.doctorId || "");
                    setAsignadoAUid(opcion?.usuarioUid || "");
                  }}
                  required={estadoSeleccionado === "Confirmada" || estadoSeleccionado === "Completada"}
                >
                  <option value="">Seleccionar especialista de Medicina o Nutrición</option>
                  {opcionesEspecialistasCita.map((opcion) => (
                    <option key={opcion.valor} value={opcion.valor}>{opcion.etiqueta}</option>
                  ))}
                </select>
              </label>
            ) : (
              <label>
                {etiquetaAsignacion}
                <select value={asignadoAUid} onChange={(event) => setAsignadoAUid(event.target.value)}>
                  <option value="">Sin asignar</option>
                  <option value={uid}>
                    {perfilUsuario?.nombre || responsable.responsableNombre} · Director del Ente
                  </option>
                  {colaboradoresPermitidos.map((colaborador) => (
                    <option key={colaborador.id} value={colaborador.id}>
                      {colaborador.nombre || colaborador.correo} · {colaborador.cargoArea || "Colaborador"}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {config.tipo === "cita" && (
              <div className="admin-appointment-assignment">
                <label>Fecha de atención asignada
                  <input
                    type="date"
                    name="fechaAsignada"
                    min={estadoSeleccionado === "Completada" && registro.fechaAsignada ? undefined : fechaHoyCR()}
                    required={estadoSeleccionado === "Confirmada" || estadoSeleccionado === "Completada"}
                    value={fechaAsignada}
                    onChange={(event) => setFechaAsignada(event.target.value)}
                  />
                </label>
                <label>Hora exacta de atención
                  <input
                    type="time"
                    name="horaAsignada"
                    step="3600"
                    required={estadoSeleccionado === "Confirmada" || estadoSeleccionado === "Completada"}
                    value={horaAsignada}
                    onChange={(event) => setHoraAsignada(event.target.value)}
                  />
                </label>
              </div>
            )}
            <label>
              {isMunicipal
                ? "Observación técnica interna (solo personal municipal)"
                : "Observación técnica interna (solo personal / doctor)"}
              <textarea
                name="observacion"
                rows={2}
                maxLength={300}
                value={observacion}
                onChange={(event) => setObservacion(event.target.value)}
                required={config.tipo !== "cita"}
              />
              <span className={`admin-character-count${observacion.length > 270 ? " is-warning" : ""}`}>
                {observacion.length} / 300 caracteres
              </span>
            </label>
            <label>
              {isMunicipal
                ? "Respuesta o seguimiento para el ciudadano"
                : "Indicaciones de seguimiento (mensaje para el paciente)"}
              <textarea
                name="indicaciones"
                rows={2}
                maxLength={300}
                value={indicaciones}
                onChange={(event) => setIndicaciones(event.target.value)}
              />
              <span className={`admin-character-count${indicaciones.length > 270 ? " is-warning" : ""}`}>
                {indicaciones.length} / 300 caracteres
              </span>
            </label>
            <label className="admin-evidence-upload" htmlFor="admin-case-evidence">
              <span className="admin-evidence-upload-title">Adjuntar evidencia fotográfica institucional</span>
              <span className="admin-evidence-upload-selection">
                <span className="admin-evidence-upload-button">Seleccionar imagen</span>
                <span className="admin-evidence-upload-name">
                  {archivo ? archivo.name : "Ningún archivo seleccionado"}
                </span>
              </span>
              <input
                key={archivo ? `${archivo.name}-${archivo.size}` : "admin-case-evidence-empty"}
                id="admin-case-evidence"
                type="file"
                accept="image/*"
                style={{ display: "none" }}
                onChange={(event) => setArchivo(event.target.files?.[0] || null)}
              />
            </label>
            {vistaPreviaArchivo && (
              <div className="admin-evidence-preview">
                <img src={vistaPreviaArchivo} alt="Vista previa de evidencia institucional" />
                <button type="button" className="admin-action-button" onClick={() => setArchivo(null)}>
                  Quitar imagen
                </button>
              </div>
            )}
            {error && config.tipo !== "cita" && <p className="admin-error" role="alert">{error}</p>}
          </form>
        </section>
      </div>
      <div className={config.tipo === "cita" ? "admin-modal-footer admin-appointment-modal-footer" : "admin-modal-footer"}>
        {config.tipo === "cita" && error && (
          <p className="admin-appointment-save-alert is-error" role="alert">
            {error}
          </p>
        )}
        <div className="admin-modal-footer-actions">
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

function DetalleCaso({ config, registro, nombreEnte, usuariosPorClave, cerrar, imprimir }) {
  const historial = historialOrdenado(registro);
  return (
    <VentanaGestion titulo={`Comprobante · ${nombreDe(registro, config)}`} cerrar={cerrar}>
      <div className="admin-receipt-detail">
        <dl className="admin-detail-grid">
          <div><dt>Código</dt><dd>{nombreDe(registro, config)}</dd></div>
          <div><dt>Módulo / Área</dt><dd>{registro.area || config.area}</dd></div>
          <div><dt>Estado</dt><dd>{estadoDe(registro, config.tipo)}</dd></div>
          <div><dt>Prioridad</dt><dd>{prioridadDe(registro)}</dd></div>
          <div><dt>Funcionario responsable</dt><dd><DatosResponsable datos={responsableDe(registro, null, nombreEnte, usuariosPorClave)} /></dd></div>
          <div><dt>Fecha de registro</dt><dd>{mostrarFecha(registro.creadoEn || registro.fecha || registro.fechaCita)}</dd></div>
        </dl>
        <h3>Descripción del reporte</h3>
        <p className="admin-record-description">{registro.descripcion || registro.titulo || nombreDe(registro, config)}</p>
        <h3>Historial de cambios y observaciones</h3>
        {historial.length ? (
          <ol className="admin-case-history">
            {historial.map((entrada, indice) => {
              const responsableMovimiento = responsableDe(registro, entrada, nombreEnte, usuariosPorClave);
              return (
                <li key={`${milisegundosDe(entrada.fecha)}-${indice}`}>
                  <strong>{entrada.estado || "Movimiento"}</strong>
                  <span>
                    Por {responsableMovimiento.nombre}
                    {responsableMovimiento.correo ? ` (${responsableMovimiento.correo})` : ""}
                    {responsableMovimiento.cargo ? ` · ${responsableMovimiento.cargo}` : ""}
                    {responsableMovimiento.ente ? ` · ${responsableMovimiento.ente}` : ""}
                    {" · "}{mostrarFecha(entrada.fecha)}
                  </span>
                  <p>{entrada.observacion || "Sin observación técnica."}</p>
                  {entrada.evidenciaUrl && (
                    <a href={entrada.evidenciaUrl} target="_blank" rel="noreferrer">Ver evidencia</a>
                  )}
                </li>
              );
            })}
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

function BandejaCasos({
  config, areaEnte, nombreEnte, datos, abrir, onReabrir, mensajeError, imprimirTodos, imprimirCaso,
  impresionDisponible, esDirectorEnte, esColaboradorEnte, esFarmaceutico = false, colaboradores = [], datosAuditoria,
  usuariosPorClave, uid, correoUsuario = "", municipalTabs = [], subVistaMunicipal, onSubVistaMunicipalChange,
}) {
  const esMunicipal = config.tipo === "tramite" || config.tipo === "reporte";
  const [vista, setVista] = useState("pendientes");
  const [busqueda, setBusqueda] = useState("");
  const [prioridadFiltro, setPrioridadFiltro] = useState("todas");
  const [asignacionFiltro, setAsignacionFiltro] = useState("todos");
  const [detalle, setDetalle] = useState(null);
  const [pagina, setPagina] = useState(1);
  const colaboradoresFiltrados = colaboradores
    .map(normalizarPerfilCuenta)
    .filter((persona) => {
      if (persona.nivelInstitucional !== "colaborador" || persona.activo === false) return false;
      if (config.tipo === "cita") return esCuentaMedica(persona);
      if (config.tipo === "medicamento") return esCuentaFarmacia(persona);
      return true;
    });
  const resueltosDelColaborador = datos.registros;
  const registrosOperativos = datos.registros.filter((registro) => {
    if (!esDirectorEnte || asignacionFiltro === "todos") return true;
    if (asignacionFiltro === "sin_asignar") return !registro.asignadoAUid;
    if (asignacionFiltro === "asignados") return Boolean(registro.asignadoAUid);
    return registro.asignadoAUid === asignacionFiltro;
  });
  const registrosEnBandeja = vista === "resueltos" ? resueltosDelColaborador : datos.registros;
  const registrosSegunAsignacion = registrosEnBandeja.filter((registro) => {
    if (!esDirectorEnte || asignacionFiltro === "todos") return true;
    if (asignacionFiltro === "sin_asignar") return !registro.asignadoAUid;
    if (asignacionFiltro === "asignados") return Boolean(registro.asignadoAUid);
    return registro.asignadoAUid === asignacionFiltro;
  });
  const conteos = registrosOperativos.reduce((conteo, registro) => {
    conteo[grupoEstado(estadoDe(registro, config.tipo))] += 1;
    return conteo;
  }, { pendientes: 0, proceso: 0, resueltos: 0 });
  const cerrados = vista === "resueltos";
  const term = normalizarTexto(busqueda);
  const registros = registrosSegunAsignacion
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
  const paginas = Math.max(1, Math.ceil(registros.length / ADMIN_CASES_PER_PAGE));
  const paginaVisible = Math.min(pagina, paginas);
  const registrosPagina = registros.slice(
    (paginaVisible - 1) * ADMIN_CASES_PER_PAGE,
    paginaVisible * ADMIN_CASES_PER_PAGE,
  );

  useEffect(() => {
    setPagina(1);
  }, [vista, busqueda, prioridadFiltro, asignacionFiltro]);

  useEffect(() => {
    if (pagina > paginas) setPagina(paginas);
  }, [pagina, paginas]);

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
            disabled={!registros.length || !impresionDisponible}
          >
            Imprimir Reportes Realizados
          </button>
        )}
      </div>
      {municipalTabs.length > 0 && (
        <div className="admin-municipal-subtabs" role="tablist" aria-label="Tipo de expediente municipal">
          {municipalTabs.map((bandeja) => (
            <button
              key={bandeja.id}
              type="button"
              role="tab"
              aria-selected={subVistaMunicipal === bandeja.id}
              aria-label={`${bandeja.label}: ${bandeja.cantidadActiva} pendientes o activos`}
              className={`admin-municipal-subtab${subVistaMunicipal === bandeja.id ? " is-active" : ""}`}
              onClick={() => onSubVistaMunicipalChange(bandeja.id)}
            >
              <span>{bandeja.label}</span>
              <b>{bandeja.cantidadActiva}</b>
            </button>
          ))}
        </div>
      )}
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
            <option value="Normal">Normal</option>
          </select>
        </label>
        {esDirectorEnte && (
          <label className="admin-assignment-filter">
            <span>Asignación</span>
            <select value={asignacionFiltro} onChange={(event) => setAsignacionFiltro(event.target.value)}>
              <option value="todos">Todos</option>
              <option value="sin_asignar">Sin asignar</option>
              <option value="asignados">Asignados</option>
              {colaboradoresFiltrados.map((persona) => (
                <option key={persona.id} value={persona.id}>
                  {persona.nombre || persona.correo || "Colaborador"}{persona.cargoArea ? ` · ${persona.cargoArea}` : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          className="admin-clear-button"
          onClick={() => {
            setBusqueda("");
            setPrioridadFiltro("todas");
            setAsignacionFiltro("todos");
          }}
          disabled={!busqueda && prioridadFiltro === "todas" && asignacionFiltro === "todos"}
        >
          Limpiar filtros
        </button>
      </div>
      {datos.cargando && <MensajeColeccion datos={datos} vacio="" />}
      {datos.error && <MensajeColeccion datos={datos} vacio="" />}
      {!datos.cargando && !datos.error && !registros.length && (
        esColaboradorEnte && vista === "resueltos" && datosAuditoria?.cargando
          ? <p className="admin-status" role="status">Cargando comprobantes de tus movimientos…</p>
          : (
        <p className="admin-status">
          {esColaboradorEnte && datos.registros.length === 0 && !registros.length
            ? "No tienes expedientes asignados actualmente por la administración de tu ente"
            : conteos[vista]
              ? "No hay solicitudes que coincidan con los filtros."
              : "No hay solicitudes en esta etapa."}
        </p>
          )
      )}
      {!datos.cargando && !datos.error && registros.length > 0 && (
        <>
        <div className={`admin-table-wrap admin-case-table-wrap${esMunicipal ? " admin-municipal-case-table-wrap" : ""}`}>
         <table className={`data-table admin-table admin-case-table${cerrados ? " is-closed" : ""}${esMunicipal ? " is-municipal" : ""}`}>
            <thead>
              {cerrados ? (
                  <tr><th>{encabezadoSolicitud}</th><th>Fecha de cierre</th><th>Estado / Prioridad</th>                  <th>Responsable</th><th>Observación técnica</th><th>Evidencia</th><th>Acciones</th></tr>
              ) : (
                  <tr><th>{encabezadoSolicitud}</th><th>Fecha</th><th>Estado / Prioridad</th><th>Observación reciente</th><th>Evidencia</th><th>Acciones</th></tr>
              )}
            </thead>
            <tbody>
              {registrosPagina.map((registro) => {
                const historial = historialOrdenado(registro);
                const cierre = historial.slice().reverse().find((entrada) => casoCerrado(entrada.estado));
                const observacion = cierre?.observacion || ultimaObservacion(registro);
                const responsableCierre = responsableDe(registro, cierre, nombreEnte, usuariosPorClave);
                const detalles = detallesDeRegistro(registro, config);
                return (
                  <tr key={registro.id}>
                    <td data-label={encabezadoSolicitud}>
                      <div className={esMunicipal ? "admin-municipal-case-title" : "admin-case-title-assignment"}>
                        <strong>{nombreDe(registro, config)}</strong>
                        <span className={`admin-assignment-badge${registro.asignadoAUid ? "" : " is-unassigned"}`}>
                          {registro.asignadoAUid
                            ? `Asignado a: ${registro.asignadoANombre || "Colaborador"}${registro.asignadoAArea ? ` · ${registro.asignadoAArea}` : ""}`
                            : "Sin asignar"}
                        </span>
                      </div>
                      {detalles.map((detalle, indice) => (
                        <span
                          className={`admin-record-subtitle${detalle.critico ? " admin-stock-critical" : ""}${["Descripción", "Motivo"].includes(detalle.etiqueta) || (esMunicipal && !detalle.etiqueta) ? " admin-case-list-description" : ""}`}
                          key={`${detalle.etiqueta}-${indice}`}
                        >
                          {detalle.etiqueta ? `${detalle.etiqueta}: ` : ""}
                          {detalle.valor}
                        </span>
                      ))}
                      <span className="admin-record-subtitle">
                        Área: {registro.area || config.area || areaEnte || "Área institucional"}
                      </span>
                    </td>
                    <td data-label={cerrados ? "Fecha de cierre" : "Fecha"}>{cerrados
                      ? mostrarFecha(registro.fechaCierre || cierre?.fecha || registro.actualizadoEn)
                      : fechaVisibleDe(registro, config, false)}
                    </td>
                    <td data-label="Estado / Prioridad">
                      <div className="admin-case-state-stack">
                        <span className={`admin-state ${claseEstadoAdministrativo(estadoDe(registro, config.tipo))}`}>{estadoDe(registro, config.tipo)}</span>
                        <span className={`admin-priority is-${normalizarTexto(prioridadDe(registro)).replace(/\s/g, "-")}`}>{prioridadDe(registro)}</span>
                      </div>
                    </td>
                    {cerrados ? (
                      <>
                        <td data-label="Responsable"><DatosResponsable datos={responsableCierre} /></td>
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
                            {config.tipo !== "cita" && (!esColaboradorEnte || coincideAsignadoCuenta(registro, uid, correoUsuario)) && (
                              <button
                                type="button"
                                className="admin-action-button admin-action-reopen"
                                onClick={() => onReabrir(config, registro)}
                              >
                                Reabrir
                              </button>
                            )}
                          </>
                        ) : (
                          <button type="button" className="admin-action-button admin-action-detail" onClick={() => abrir(config, registro)}>
                            Gestionar Expediente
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
        <AdminPaginacion
          pagina={paginaVisible}
          paginas={paginas}
          total={registros.length}
          porPagina={ADMIN_CASES_PER_PAGE}
          onChange={setPagina}
          etiqueta={`Paginación de ${config.label}`}
        />
        </>
      )}
      {detalle && (
        <DetalleCaso
          config={detalle.config}
          registro={detalle.registro}
          nombreEnte={nombreEnte}
          usuariosPorClave={usuariosPorClave}
          cerrar={() => setDetalle(null)}
          imprimir={imprimirCaso}
        />
      )}
    </section>
  );
}

function filasDeAuditoria(configuraciones, fuentes, nombreEnte, uid = "", correoUsuario = "", esColaboradorEnte = false, usuariosPorClave = null) {
  return configuraciones.flatMap((config) => {
    const registros = fuentes[config.nombre]?.registros || [];
    return registros.flatMap((registro) => {
      const historial = historialOrdenado(registro);
      const expedienteAsignado = esColaboradorEnte && coincideAsignadoCuenta(registro, uid, correoUsuario);
      const involucradoEnRegistro = registro.prescritoPorUid === uid || registro.gestionadoPor === uid || registro.responsableUid === uid;
      if (esColaboradorEnte
        && !expedienteAsignado
        && !involucradoEnRegistro
        && !historial.some((movimiento) => movimiento.responsableUid === uid || movimiento.userId === uid)) {
        return [];
      }
      if (config.tipo === "medicamento" && registro.origen !== "institucional" && !historial.length) {
        return [];
      }
      const movimientosIniciales = historial.length
        ? historial
        : [{
          estado: estadoDe(registro, config.tipo),
          observacion: ultimaObservacion(registro),
          responsableNombre: registro.responsableNombre,
          responsableCorreo: registro.responsableCorreo,
          responsableUid: registro.responsableUid,
          responsableCargo: registro.responsableCargo,
          enteResponsable: registro.enteResponsable || nombreEnte,
          fecha: marcaTiempoDe(registro),
          tipoEvento: "registro",
        }];
      const movimientos = esColaboradorEnte && !expedienteAsignado
        ? movimientosIniciales.filter((movimiento) =>
          movimiento.responsableUid === uid
          || movimiento.userId === uid
          || (correoUsuario && normalizarTexto(movimiento.responsableCorreo) === correoUsuario))
        : movimientosIniciales;
      return movimientos.map((movimiento) => {
        const responsable = responsableDe(registro, movimiento, nombreEnte, usuariosPorClave);
        const estadoActual = config.tipo === "especialista"
          ? registro.activo === false ? "Inactivo" : "Activo"
          : config.tipo === "agenda"
            ? registro.activo === false ? "Inactiva" : "Disponible"
            : estadoDe(registro, config.tipo);
        const accion = {
          reapertura: "Caso reabierto",
          registro: "Registro inicial",
          antropometria: "Medición antropométrica registrada",
          prescripcion: "Medicamento institucional prescrito",
          reposicion: "Solicitud de reposición gestionada",
          especialista: "Cuerpo médico actualizado",
          agenda: "Disponibilidad médica publicada",
          asignacion: "Asignación de expediente actualizada",
        }[movimiento.tipoEvento] || `Estado actualizado a ${movimiento.estado || estadoDe(registro, config.tipo)}`;
        return {
          config,
          registro,
          codigo: nombreDe(registro, config),
          asunto: descripcionBreve(registro, config),
          area: registro.area || config.area,
          estado: estadoActual,
          accion,
          responsableNombre: responsable.nombre,
          responsableCorreo: responsable.correo,
          responsableCargo: responsable.cargo,
          responsableUid: responsable.uid,
          responsableKey: responsable.clave,
          enteResponsable: responsable.ente,
          doctorAsignadoId: responsable.doctorAsignadoId,
          doctorAsignadoNombre: responsable.doctorAsignadoNombre,
          doctorEspecialidad: responsable.doctorEspecialidad,
          asignadoAUid: registro.asignadoAUid || "",
          asignadoANombre: registro.asignadoANombre || "",
          asignadoAArea: registro.asignadoAArea || "",
          fecha: marcaTiempoDe(movimiento) || marcaTiempoDe(registro),
          observacion: movimiento.observacion || "—",
        };
      });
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

async function cargarFaviconPdf() {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}img/Favicon.png`);
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

async function descargarAuditoriaMedicoPdf({ filas, nombreMedico, especialidad, nombreEnte }) {
  const favicon = await cargarFaviconPdf();
  const pdf = new jsPDF({ format: "a4", compress: true });
  const ancho = pdf.internal.pageSize.getWidth();
  const alto = pdf.internal.pageSize.getHeight();
  const m = 15;
  const cont = ancho - m * 2;
  const fin = alto - 22;
  const azulOscuro = "#0b3552";
  const azulPacifico = "#114b72";
  const verdeEsmeralda = "#137a6b";
  const fondoSuave = "#eef3f7";
  const borde = "#dce6ef";
  const texto = "#132638";
  const tenue = "#516475";
  const emision = mostrarFecha(new Date());
  let y = 0;

  pdf.setProperties({ title: "Auditoría Médica - Mi Bitácora", author: "Costa Rica Conecta" });

  const escribir = (val, x, pos, { size = 9, color = texto, bold = false, align = "left" } = {}) => {
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(size);
    pdf.setTextColor(color);
    pdf.text(String(val ?? "—"), x, pos, { align });
  };

  const dibujarEncabezado = (primera = false) => {
    if (!primera) pdf.addPage();
    if (favicon) pdf.addImage(favicon, "PNG", m, 11, 11, 11, "favicon");
    escribir("Costa Rica Conecta", favicon ? m + 14 : m, 18, { size: 13, color: azulOscuro, bold: true });
    escribir(nombreEnte || "Centro de Salud Integral", ancho - m, 18, { size: 9, color: tenue, align: "right" });
    pdf.setFillColor(verdeEsmeralda);
    pdf.rect(m, 25, cont, 0.8, "F");
    escribir("Mi Bitácora · Auditoría Médica", m, 35, { size: 16, color: azulPacifico, bold: true });
    y = 42;
  };

  dibujarEncabezado(true);

  pdf.setFillColor(fondoSuave);
  pdf.setDrawColor(borde);
  pdf.roundedRect(m, y, cont, 22, 2, 2, "FD");
  const colW = cont / 3;
  escribir("Médico tratante", m + 4, y + 6.5, { size: 8, color: tenue, bold: true });
  escribir(String(nombreMedico || "Personal médico").slice(0, 34), m + 4, y + 12.5, { size: 9.5, color: azulPacifico, bold: true });
  escribir("Especialidad", m + colW + 4, y + 6.5, { size: 8, color: tenue, bold: true });
  escribir(String(especialidad || "Medicina General").slice(0, 30), m + colW + 4, y + 12.5, { size: 9.5, color: azulPacifico, bold: true });
  escribir("Fecha de emisión", m + colW * 2 + 4, y + 6.5, { size: 8, color: tenue, bold: true });
  escribir(emision, m + colW * 2 + 4, y + 12.5, { size: 9.5, color: azulPacifico, bold: true });
  escribir(`Total de registros: ${filas.length}`, m + 4, y + 18.8, { size: 8, color: verdeEsmeralda, bold: true });
  y += 28;

  const cols = [
    ["Fecha y hora", 36],
    ["Acción / Estado", 44],
    ["Paciente", 38],
    ["Detalle", cont - 118],
  ];

  const dibujarCabeceraTabla = () => {
    pdf.setFillColor(azulPacifico);
    pdf.roundedRect(m, y, cont, 8.5, 1.2, 1.2, "F");
    let x = m + 2.5;
    cols.forEach(([etiq, wCol]) => {
      escribir(etiq, x, y + 5.7, { size: 8.5, color: "#ffffff", bold: true });
      x += wCol;
    });
    y += 8.5;
  };

  const ordenadas = [...filas].sort((a, b) => milisegundosDe(a.fecha) - milisegundosDe(b.fecha));
  if (!ordenadas.length) {
    escribir("No hay registros de bitácora disponibles para exportar.", m, y + 5, { size: 9.5, color: tenue });
  } else {
    dibujarCabeceraTabla();
    ordenadas.forEach((fila, idx) => {
      const paciente = fila.registro?.usuarioNombre
        || fila.registro?.nombrePaciente
        || fila.registro?.pacienteNombre
        || fila.registro?.propietarioNombre
        || "—";
      const valores = [
        mostrarFecha(fila.fecha),
        `${fila.accion || "Movimiento"} (${fila.estado || "—"})`,
        paciente,
        fila.observacion || fila.asunto || "—",
      ];
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(8.2);
      const celdas = valores.map((v, i) => pdf.splitTextToSize(String(v ?? "—"), cols[i][1] - 4.5));
      const maxLineas = Math.max(...celdas.map((c) => c.length), 1);
      const altoFila = maxLineas * 4 + 4.5;
      if (y + altoFila > fin) {
        dibujarEncabezado(false);
        dibujarCabeceraTabla();
      }
      pdf.setFillColor(idx % 2 === 0 ? fondoSuave : "#ffffff");
      pdf.rect(m, y, cont, altoFila, "F");
      let x = m + 2.5;
      celdas.forEach((lineas, i) => {
        lineas.forEach((txt, j) => escribir(txt, x, y + 4.8 + j * 4, { size: 8.2 }));
        x += cols[i][1];
      });
      y += altoFila;
      pdf.setDrawColor(borde);
      pdf.line(m, y, ancho - m, y);
    });
  }

  const paginas = pdf.getNumberOfPages();
  for (let p = 1; p <= paginas; p += 1) {
    pdf.setPage(p);
    pdf.setDrawColor(borde);
    pdf.line(m, alto - 16, ancho - m, alto - 16);
    escribir("Costa Rica Conecta · Bitácora Institucional", m, alto - 10, { size: 8, color: tenue });
    escribir(`Página ${p} de ${paginas}`, ancho - m, alto - 10, { size: 8, color: tenue, align: "right" });
  }

  pdf.save("Auditoria-Medica-Bitacora.pdf");
}

function AuditoriaInstitucional({
  filas, cargando, error, imprimir, esDirectorEnte, esMedico = false,
  perfilUsuario = null, responsable = null, nombreEnte = "Centro de Salud Integral",
}) {
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [estadoFiltro, setEstadoFiltro] = useState("todos");
  const [responsableFiltro, setResponsableFiltro] = useState("todos");
  const [asignadoFiltro, setAsignadoFiltro] = useState("todos");
  const [buscarCodigo, setBuscarCodigo] = useState("");
  const [pagina, setPagina] = useState(1);
  const [generandoPdf, setGenerandoPdf] = useState(false);
  const funcionarios = [...new Map(filas
    .filter((fila) => fila.responsableKey)
    .map((fila) => [fila.responsableKey, {
      clave: fila.responsableKey,
      nombre: fila.responsableNombre,
      correo: fila.responsableCorreo,
    }])).values()]
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const asignados = [...new Map(filas
    .filter((fila) => fila.asignadoAUid)
    .map((fila) => [fila.asignadoAUid, {
      uid: fila.asignadoAUid,
      nombre: fila.asignadoANombre || "Colaborador",
      area: fila.asignadoAArea || "",
    }])).values()]
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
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
    const coincideResponsable = responsableFiltro === "todos" || fila.responsableKey === responsableFiltro;
    const coincideAsignado = asignadoFiltro === "todos"
      || (asignadoFiltro === "sin_asignar" ? !fila.asignadoAUid : fila.asignadoAUid === asignadoFiltro);
    return coincideDesde && coincideHasta && coincideEstado && coincideCodigo && coincideResponsable && coincideAsignado;
  });
  const paginas = Math.max(1, Math.ceil(filtradas.length / ADMIN_AUDIT_PER_PAGE));
  const paginaVisible = Math.min(pagina, paginas);
  const filasPagina = filtradas.slice(
    (paginaVisible - 1) * ADMIN_AUDIT_PER_PAGE,
    paginaVisible * ADMIN_AUDIT_PER_PAGE,
  );

  useEffect(() => {
    setPagina(1);
  }, [desde, hasta, estadoFiltro, responsableFiltro, asignadoFiltro, buscarCodigo]);

  useEffect(() => {
    if (pagina > paginas) setPagina(paginas);
  }, [pagina, paginas]);

  const exportarPdfMedico = async () => {
    if (generandoPdf || cargando || error) return;
    setGenerandoPdf(true);
    try {
      await descargarAuditoriaMedicoPdf({
        filas: filtradas,
        nombreMedico: perfilUsuario?.nombre || responsable?.responsableNombre || "Personal médico",
        especialidad: perfilUsuario?.cargoArea || responsable?.responsableCargo || "Medicina General",
        nombreEnte,
      });
    } finally {
      setGenerandoPdf(false);
    }
  };

  return (
    <div className="admin-audit-layout">
      <section className="admin-card admin-audit-controls">
        <div className="admin-audit-heading">
          <div>
            <span className="admin-eyebrow">Control y trazabilidad</span>
            <h2>{esMedico ? "Mi Bitácora" : "Auditoría Institucional"}</h2>
            <p>Movimientos registrados para este ente, ordenados por fecha y hora.</p>
          </div>
          {esMedico && (
            <button
              type="button"
              className="admin-action-button admin-primary-action"
              onClick={exportarPdfMedico}
              disabled={cargando || error || generandoPdf || !filtradas.length}
            >
              {generandoPdf ? "Generando PDF…" : "Imprimir / Descargar Auditoría PDF"}
            </button>
          )}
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
            Funcionario responsable
            <select value={responsableFiltro} onChange={(event) => setResponsableFiltro(event.target.value)}>
              <option value="todos">Todos los funcionarios</option>
              {funcionarios.map((funcionario) => (
                <option key={funcionario.clave} value={funcionario.clave}>
                  {funcionario.nombre}{funcionario.correo ? ` · ${funcionario.correo}` : ""}
                </option>
              ))}
            </select>
          </label>
          {esDirectorEnte && (
            <label>
              Expediente asignado a
              <select value={asignadoFiltro} onChange={(event) => setAsignadoFiltro(event.target.value)}>
                <option value="todos">Todos los colaboradores</option>
                <option value="sin_asignar">Sin asignar</option>
                {asignados.map((persona) => (
                  <option key={persona.uid} value={persona.uid}>
                    {persona.nombre}{persona.area ? ` · ${persona.area}` : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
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
                {filasPagina.map((fila, indice) => (
                  <tr key={`${fila.registro.id}-${milisegundosDe(fila.fecha)}-${indice}`}>
                    <td data-label="Código del caso">{fila.codigo}</td>
                    <td data-label="Módulo / Área">{fila.area}</td>
                    <td data-label="Estado actual"><span className={`admin-state ${claseEstadoAdministrativo(fila.estado)}`}>{fila.estado}</span></td>
                    <td data-label="Última acción registrada">{fila.accion}</td>
                    <td data-label="Ente / Funcionario responsable">
                      <DatosResponsable datos={{
                        nombre: fila.responsableNombre,
                        correo: fila.responsableCorreo,
                        cargo: fila.responsableCargo,
                        ente: fila.enteResponsable,
                        doctorAsignadoId: fila.doctorAsignadoId,
                        doctorAsignadoNombre: fila.doctorAsignadoNombre,
                        doctorEspecialidad: fila.doctorEspecialidad,
                      }} />
                    </td>
                    <td data-label="Fecha y hora">{mostrarFecha(fila.fecha)}</td>
                    <td data-label="Observación técnica">{fila.observacion}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!cargando && !error && (
          <AdminPaginacion
            pagina={paginaVisible}
            paginas={paginas}
            total={filtradas.length}
            porPagina={ADMIN_AUDIT_PER_PAGE}
            onChange={setPagina}
            etiqueta="Paginación de auditoría"
          />
        )}
      </section>
    </div>
  );
}

function AdminPrintDocument({ payload, nombreEnte, usuariosPorClave }) {
  if (!payload) return null;
  const emision = mostrarFecha(payload.emitidoEn);
  const historial = payload.registro ? historialOrdenado(payload.registro) : [];
  const responsableActual = payload.registro
    ? responsableDe(payload.registro, null, nombreEnte, usuariosPorClave)
    : null;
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
          <span>
            <b>Emitido por:</b> {payload.responsableNombre || nombreEnte}
            {payload.responsableCorreo ? ` · ${payload.responsableCorreo}` : ""}
            {payload.responsableCargo ? ` · ${payload.responsableCargo}` : ""}
          </span>
        </div>
      </header>
      {payload.tipo === "auditoria" && (
        <table className="admin-print-table">
          <thead><tr><th>Código</th><th>Asunto / Descripción breve</th><th>Estado</th><th>Responsable</th><th>Fecha</th><th>Observación técnica</th></tr></thead>
          <tbody>{payload.filas.map((fila, indice) => (
            <tr key={`${fila.registro.id}-${milisegundosDe(fila.fecha)}-${indice}`}>
              <td>{fila.codigo}</td><td>{fila.asunto}</td><td>{fila.estado}</td>
              <td><DatosResponsable datos={{
                nombre: fila.responsableNombre,
                correo: fila.responsableCorreo,
                cargo: fila.responsableCargo,
                ente: fila.enteResponsable,
                doctorAsignadoId: fila.doctorAsignadoId,
                doctorAsignadoNombre: fila.doctorAsignadoNombre,
                doctorEspecialidad: fila.doctorEspecialidad,
              }} /></td><td>{mostrarFecha(fila.fecha)}</td><td>{fila.observacion}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {payload.tipo === "reportes" && (
        <table className="admin-print-table">
          <thead><tr><th>Código</th><th>Asunto / Descripción breve</th><th>Estado</th><th>Responsable</th><th>Fecha</th><th>Observación técnica</th></tr></thead>
          <tbody>{payload.casos.map(({ config, registro }) => {
            const cierre = historialOrdenado(registro).slice().reverse()
              .find((entrada) => casoCerrado(entrada.estado));
            const responsableCierre = responsableDe(registro, cierre, nombreEnte, usuariosPorClave);
            return (
              <tr key={`${config.nombre}-${registro.id}`}>
                <td>{nombreDe(registro, config)}</td><td>{descripcionBreve(registro, config)}</td>
                <td>{estadoDe(registro, config.tipo)}</td>
                <td><DatosResponsable datos={responsableCierre} /></td>
                <td>{mostrarFecha(registro.fechaCierre || registro.actualizadoEn)}</td><td>{ultimaObservacion(registro)}</td>
              </tr>
            );
          })}</tbody>
        </table>
      )}
      {payload.tipo === "comprobante" && (
        <section className="admin-print-receipt">
          <dl>
            <div><dt>Código del caso</dt><dd>{nombreDe(payload.registro, payload.config)}</dd></div>
            <div><dt>Solicitante</dt><dd>{solicitanteDe(payload.registro)}</dd></div>
            <div><dt>Estado</dt><dd>{estadoDe(payload.registro, payload.config.tipo)}</dd></div>
            <div><dt>Funcionario responsable</dt><dd><DatosResponsable datos={responsableActual} /></dd></div>
            <div><dt>Fecha</dt><dd>{mostrarFecha(payload.registro.fechaCierre || payload.registro.actualizadoEn || payload.registro.creadoEn || payload.registro.fecha)}</dd></div>
            <div><dt>Asunto / Descripción breve</dt><dd>{descripcionBreve(payload.registro, payload.config)}</dd></div>
          </dl>
          <h2>Historial de cambios y observaciones técnicas</h2>
          {historial.length ? <ol>{historial.map((entrada, indice) => {
            const responsableMovimiento = responsableDe(payload.registro, entrada, nombreEnte, usuariosPorClave);
            return (
              <li key={`${milisegundosDe(entrada.fecha)}-${indice}`}>
                <strong>{entrada.estado || "Movimiento"}</strong>
                <span>
                  Por {responsableMovimiento.nombre}
                  {responsableMovimiento.correo ? ` (${responsableMovimiento.correo})` : ""}
                  {responsableMovimiento.cargo ? ` · ${responsableMovimiento.cargo}` : ""}
                  {responsableMovimiento.ente ? ` · ${responsableMovimiento.ente}` : ""}
                  {" · "}{mostrarFecha(entrada.fecha)}
                </span>
                <p>{entrada.observacion || "Sin observación técnica."}</p>
              </li>
            );
          })}</ol> : <p>{ultimaObservacion(payload.registro)}</p>}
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

function AdminPaginacion({ pagina, paginas, onChange, total, porPagina, etiqueta }) {
  if (paginas <= 1) return null;
  const inicio = (pagina - 1) * porPagina + 1;
  const fin = Math.min(pagina * porPagina, total);
  return (
    <nav className="admin-pagination" aria-label={etiqueta || "Paginación"}>
      <span className="admin-pagination-count">Mostrando {inicio}–{fin} de {total}</span>
      <div>
        <button type="button" className="admin-action-button" onClick={() => onChange(pagina - 1)} disabled={pagina <= 1}>
          Anterior
        </button>
        <span aria-live="polite">Página {pagina} de {paginas}</span>
        <button type="button" className="admin-action-button" onClick={() => onChange(pagina + 1)} disabled={pagina >= paginas}>
          Siguiente
        </button>
      </div>
    </nav>
  );
}

function CuentasDelEnte({ rol, nombreEnte, uid, esDirectorEnte }) {
  const cuentas = useColeccion(
    "usuarios",
    esDirectorEnte,
    "rol",
    rol === "admin_salud" ? ["admin_salud", "admin_farmacia"] : rol,
  );
  const [nombre, setNombre] = useState("");
  const [usuario, setUsuario] = useState("");
  const [cargoArea, setCargoArea] = useState("");
  const [codigoProfesional, setCodigoProfesional] = useState("");
  const [contrasena, setContrasena] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [cuentaAEliminar, setCuentaAEliminar] = useState(null);
  const [eliminandoCuentaId, setEliminandoCuentaId] = useState("");
  const [cuentasEliminadasLocal, setCuentasEliminadasLocal] = useState([]);
  const [aviso, setAviso] = useState(null);
  const [buscarCuenta, setBuscarCuenta] = useState("");
  const [pagina, setPagina] = useState(1);
  useModalScrollLock(Boolean(cuentaAEliminar));
  const cuentasVisibles = registrosDe(cuentas)
    .filter((cuenta) => cuenta && typeof cuenta === "object")
    .filter((cuenta) => !(Array.isArray(cuentasEliminadasLocal) ? cuentasEliminadasLocal : []).includes(cuenta.id))
    .map(normalizarPerfilCuenta);
  const areasSugeridas = {
    admin_municipal: ["Infraestructura", "Obras Públicas", "Electricidad", "Iluminación", "Saneamiento", "Gestión Comunitaria", "Administración"],
    admin_salud: ["Medicina General", "Nutrición Clínica", "Farmacia"],
  }[rol] || [];
  const esAdministradorProtegido = (cuenta) => {
    const correo = normalizarTexto(cuenta.correo);
    const nombreCuenta = normalizarTexto(cuenta.nombre);
    return cuenta.nivelInstitucional !== "colaborador"
      || cuenta.id === uid
      || ["salud@costaricaconecta.cr", "municipalidad@costaricaconecta.cr"].includes(correo)
      || ["director del ente", "administrador principal"].includes(nombreCuenta);
  };
  const termCuenta = normalizarTexto(buscarCuenta);
  const cuentasFiltradas = cuentasVisibles.filter((cuenta) =>
    normalizarTexto([cuenta.nombre, cuenta.correo, cuenta.cargoArea, cuenta.nivelInstitucional].join(" ")).includes(termCuenta),
  );
  const paginas = Math.max(1, Math.ceil(cuentasFiltradas.length / ADMIN_STAFF_PER_PAGE));
  const paginaVisible = Math.min(pagina, paginas);
  const cuentasPagina = cuentasFiltradas.slice(
    (paginaVisible - 1) * ADMIN_STAFF_PER_PAGE,
    paginaVisible * ADMIN_STAFF_PER_PAGE,
  );

  useEffect(() => {
    setPagina(1);
  }, [buscarCuenta]);

  useEffect(() => {
    if (pagina > paginas) setPagina(paginas);
  }, [pagina, paginas]);

  async function registrar(event) {
    event.preventDefault();
    if (guardando) return;
    const usuarioCorreo = usuario.trim().toLowerCase();
    const areaElegida = cargoArea.trim();
    if (!nombre.trim() || !areaElegida) {
      setAviso({ error: true, texto: "Completa el nombre y el área o especialidad asignada." });
      return;
    }
    if (rol === "admin_salud" && !areasSugeridas.includes(areaElegida)) {
      setAviso({ error: true, texto: "Selecciona Medicina General, Nutrición Clínica o Farmacia." });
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
    let perfilCreado = false;

    try {
      appSecundaria = initializeApp(app.options, "SecondaryAdminCreator");
      authSecundario = getAuth(appSecundaria);
      const credencial = await createUserWithEmailAndPassword(authSecundario, correo, contrasena);
      nuevaCuenta = credencial.user;
      await updateProfile(nuevaCuenta, { displayName: nombre.trim() });
      const batch = writeBatch(db);
      batch.set(doc(db, "usuarios", nuevaCuenta.uid), {
        nombre: nombre.trim(),
        correo,
        rol,
        nivelInstitucional: "colaborador",
        cargoArea: areaElegida,
        ...(rol === "admin_salud" ? { codigoProfesional: codigoProfesional.trim() } : {}),
        activo: true,
        creadoPor: uid,
        creadoEn: serverTimestamp(),
      });
      if (rol === "admin_salud" && ["Medicina General", "Nutrición Clínica"].includes(areaElegida)) {
        const especialistaRef = doc(db, "cuerpo_medico", nuevaCuenta.uid);
        batch.set(especialistaRef, {
          usuarioUid: nuevaCuenta.uid,
          correo,
          nombre: nombre.trim(),
          especialidad: areaElegida === "Nutrición Clínica" ? "Nutrición" : areaElegida,
          cargoArea: areaElegida,
          codigoProfesional: codigoProfesional.trim(),
          activo: true,
          creadoEn: serverTimestamp(),
        }, { merge: true });
      }
      await batch.commit();
      perfilCreado = true;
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
          if (!errorOperacion && !perfilCreado) errorOperacion = errorLimpieza;
        }
      }
      if (appSecundaria) {
        try {
          await deleteApp(appSecundaria);
        } catch (errorLimpieza) {
          console.error("No se pudo eliminar la instancia secundaria:", errorLimpieza);
          if (!errorOperacion && !perfilCreado) errorOperacion = errorLimpieza;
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
      setCargoArea("");
      setCodigoProfesional("");
      setContrasena("");
      setAviso({ texto: "Cuenta institucional creada." });
    }
    setGuardando(false);
  }

  async function cambiarEstadoCuenta(cuenta) {
    if (!esDirectorEnte || cuenta.nivelInstitucional !== "colaborador") return;
    const nuevoEstado = cuenta.activo === false;
    setAviso(null);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, "usuarios", cuenta.id), {
        activo: nuevoEstado,
        actualizadoEn: serverTimestamp(),
      });
      if (rol === "admin_salud" && esCuentaMedica(cuenta)) {
        const vinculados = await getDocs(query(
          collection(db, "cuerpo_medico"),
          where("usuarioUid", "==", cuenta.id),
        ));
        const especialista = {
          usuarioUid: cuenta.id,
          correo: cuenta.correo || "",
          nombre: cuenta.nombre || "",
          especialidad: normalizarTexto(cuenta.cargoArea).includes("nutricion")
            ? "Nutrición"
            : "Medicina General",
          cargoArea: cuenta.cargoArea || "",
          codigoProfesional: cuenta.codigoProfesional || "",
          activo: nuevoEstado,
          actualizadoEn: serverTimestamp(),
        };
        batch.set(doc(db, "cuerpo_medico", cuenta.id), especialista, { merge: true });
        vinculados.docs.forEach((registro) => {
          if (registro.id !== cuenta.id) {
            batch.set(registro.ref, especialista, { merge: true });
          }
        });
      }
      await batch.commit();
      setAviso({ texto: `Cuenta de ${cuenta.nombre || cuenta.correo} ${nuevoEstado ? "activada" : "desactivada"}.` });
    } catch (error) {
      setAviso({ error: true, texto: error.message || "No se pudo actualizar el estado de la cuenta." });
    }
  }

  async function confirmarEliminarCuenta() {
    const cuenta = cuentaAEliminar;
    if (!esDirectorEnte || !cuenta || cuenta.nivelInstitucional !== "colaborador"
      || esAdministradorProtegido(cuenta) || eliminandoCuentaId) {
      setCuentaAEliminar(null);
      return;
    }

    setEliminandoCuentaId(cuenta.id);
    setAviso(null);
    try {
      const documentosEspecialista = rol === "admin_salud" && esCuentaMedica(cuenta)
        ? await getDocs(query(collection(db, "cuerpo_medico"), where("usuarioUid", "==", cuenta.id)))
        : null;
      const eliminacionesEspecialista = documentosEspecialista?.docs.map((registro) => deleteDoc(registro.ref)) || [];
      await Promise.all(eliminacionesEspecialista);
      await deleteDoc(doc(db, "usuarios", cuenta.id));
      setCuentasEliminadasLocal((actuales) => [...actuales, cuenta.id]);
      setCuentaAEliminar(null);
      setAviso({ texto: `La cuenta de ${cuenta.nombre || cuenta.correo} fue eliminada.` });
    } catch (error) {
      setAviso({ error: true, texto: error.message || "No se pudo eliminar la cuenta del colaborador." });
    } finally {
      setEliminandoCuentaId("");
    }
  }

  if (!esDirectorEnte) return null;

  return (
    <section className="admin-card admin-accounts">
      <div className="admin-section-heading">
        <div>
          <h2>{rol === "admin_salud" ? "Personal y Agenda" : "Personal del Ente"}</h2>
          <p>Registra personas autorizadas para {textoDe(nombreEnte, "el ente")}.</p>
        </div>
      </div>
      <form className="admin-form admin-account-form" onSubmit={registrar}>
        <label>
          Nombre completo
          <input value={nombre} onChange={(event) => setNombre(event.target.value)} maxLength={120} required />
        </label>
        <label>
          Área / Especialidad asignada
          {rol === "admin_salud" ? (
            <select value={cargoArea} onChange={(event) => setCargoArea(event.target.value)} required>
              <option value="">Seleccionar área o especialidad</option>
              {areasSugeridas.map((areaSugerida) => (
                <option key={areaSugerida} value={areaSugerida}>{areaSugerida}</option>
              ))}
            </select>
          ) : (
            <>
              <input
                list="admin-account-area-suggestions"
                value={cargoArea}
                onChange={(event) => setCargoArea(event.target.value)}
                maxLength={120}
                required
              />
              <datalist id="admin-account-area-suggestions">
                {areasSugeridas.map((areaSugerida) => <option key={areaSugerida} value={areaSugerida} />)}
              </datalist>
            </>
          )}
        </label>
        {rol === "admin_salud" && ["Medicina General", "Nutrición Clínica"].includes(cargoArea) && (
          <label>
            Código profesional (opcional)
            <input
              value={codigoProfesional}
              onChange={(event) => setCodigoProfesional(event.target.value)}
              maxLength={80}
            />
          </label>
        )}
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
        <div className="admin-account-form-footer">
          <p className="admin-role-lock">Rol asignado automáticamente: <strong>{rol}</strong> · Nivel institucional: <strong>Colaborador</strong></p>
          <button type="submit" className="btn-primary" disabled={guardando}>
            {guardando ? "Creando cuenta…" : "Crear cuenta del ente"}
          </button>
        </div>
        {aviso && <p className={aviso.error ? "admin-error" : "admin-success"} role={aviso.error ? "alert" : "status"}>{aviso.texto}</p>}
      </form>

      <div className="admin-account-list">
        <h3>Personal registrado de {textoDe(nombreEnte, "el ente")}</h3>
        <MensajeColeccion datos={cuentas} vacio="No hay cuentas registradas con este rol." />
        {!cuentas.cargando && !cuentas.error && cuentasVisibles.length > 0 && (
          <>
            <label className="admin-search-field admin-directory-search">
              <span>Buscar por nombre, correo o área</span>
              <input
                type="search"
                value={buscarCuenta}
                onChange={(event) => setBuscarCuenta(event.target.value)}
                placeholder="Nombre, correo o cargo"
              />
            </label>
            {cuentasPagina.length ? (
              <div className="admin-account-cards">
                {cuentasPagina.map((cuenta) => (
                  <article className="admin-account-card" key={cuenta.id}>
                    <div className="admin-account-card-main">
                      <strong>{textoDe(cuenta.nombre, "Usuario")}</strong>
                      <span>{textoDe(cuenta.cargoArea, "Área institucional")} · {textoDe(cuenta.nivelInstitucional) === "colaborador" ? "Colaborador" : "Director del Ente"}{textoDe(cuenta.codigoProfesional) ? ` · Código ${textoDe(cuenta.codigoProfesional)}` : ""}</span>
                    </div>
                    <span className="admin-account-card-email">{textoDe(cuenta.correo, "Sin correo institucional")}</span>
                    <span className={`admin-state admin-account-card-status ${cuenta.activo === false ? "is-resueltos" : "is-proceso"}`}>
                      {cuenta.activo === false ? "Inactivo" : "Activo"}
                    </span>
                    {cuenta.nivelInstitucional === "colaborador" && (
                      <div className="admin-account-card-actions">
                        <button
                          type="button"
                          className="admin-action-button admin-account-card-action"
                          onClick={() => cambiarEstadoCuenta(cuenta)}
                        >
                          {cuenta.activo === false ? "Activar" : "Desactivar"}
                        </button>
                        {!esAdministradorProtegido(cuenta) && (
                          <button
                            type="button"
                            className="admin-action-button admin-account-card-delete"
                            onClick={() => setCuentaAEliminar(cuenta)}
                            disabled={Boolean(eliminandoCuentaId)}
                          >
                            Eliminar
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <p className="admin-status admin-empty-state">No hay cuentas que coincidan con la búsqueda.</p>
            )}
            <AdminPaginacion
              pagina={paginaVisible}
              paginas={paginas}
              total={cuentasFiltradas.length}
              porPagina={ADMIN_STAFF_PER_PAGE}
              onChange={setPagina}
              etiqueta="Paginación de cuentas del ente"
            />
          </>
        )}
      </div>
      <ConfirmDialog
        open={Boolean(cuentaAEliminar)}
        title="Eliminar colaborador"
        description={`Se eliminará el registro de ${textoDe(cuentaAEliminar?.nombre || cuentaAEliminar?.correo, "este colaborador")} del ente y su personal médico asociado, si corresponde. Esta acción no se puede deshacer.`}
        confirmLabel={eliminandoCuentaId ? "Eliminando…" : "Eliminar"}
        cancelLabel="Cancelar"
        confirmDisabled={Boolean(eliminandoCuentaId)}
        danger
        onConfirm={confirmarEliminarCuenta}
        onCancel={() => {
          if (!eliminandoCuentaId) setCuentaAEliminar(null);
        }}
      />
    </section>
  );
}

function citaConfirmadaParaTurno(citas, turno) {
  const citasDisponibles = Array.isArray(citas) ? citas.filter((cita) => cita && typeof cita === "object") : [];
  if (!turno || typeof turno !== "object") return undefined;
  return citasDisponibles.find((cita) => {
    if (cita.estado !== "Confirmada") return false;
    const fechaCita = cita.fechaConfirmada || cita.fechaAsignada || cita.fechaCita || cita.fecha;
    const horaCita = cita.horaConfirmada || cita.horaAsignada || cita.horaCita;
    if (fechaCita !== turno.fecha || horaCita !== turno.hora) return false;
    const doctorIds = [cita.doctorId, cita.doctorAsignadoId, cita.especialistaId, cita.asignadoAUid].filter(Boolean);
    return cita.turnoMedicoId === turno.id
      || cita.agendaMedicaId === turno.id
      || cita.id === turno.citaId
      || (turno.consultorio && cita.consultorio === turno.consultorio)
      || (turno.doctorId && doctorIds.includes(turno.doctorId));
  });
}

function citaConfirmadaEnConsultorio(citas, fecha, hora, consultorio) {
  const citasDisponibles = Array.isArray(citas) ? citas.filter((cita) => cita && typeof cita === "object") : [];
  return citasDisponibles.find((cita) =>
    cita.estado === "Confirmada"
    && (cita.fechaConfirmada || cita.fechaAsignada || cita.fechaCita || cita.fecha) === fecha
    && (cita.horaConfirmada || cita.horaAsignada || cita.horaCita) === hora
    && cita.consultorio === consultorio,
  );
}

function identificadorDoctor(doctor) {
  const candidatos = [doctor?.id, doctor?.uid, doctor?.usuarioUid, doctor?.doctorId];
  return candidatos.find((valor) => typeof valor === "string" && valor.trim())?.trim() || "";
}

function GestorTurnosMedicos({
  fecha, hora, doctores, turnos, citas = [], cerrar, onTurnoGuardado, onTurnoEliminado,
}) {
  const doctoresDisponibles = Array.isArray(doctores)
    ? doctores.filter((doctor) => doctor && typeof doctor === "object" && identificadorDoctor(doctor))
    : [];
  const turnosDisponibles = Array.isArray(turnos) ? turnos.filter((turno) => turno && typeof turno === "object") : [];
  const citasDisponibles = Array.isArray(citas) ? citas.filter((cita) => cita && typeof cita === "object") : [];
  const [doctorId, setDoctorId] = useState(() => identificadorDoctor(doctoresDisponibles[0]));
  const [consultorio, setConsultorio] = useState("Consultorio 1");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const turnosFranja = turnosDisponibles.filter((turno) =>
    turno.fecha === fecha && turno.hora === hora && turno.activo !== false,
  );
  const doctorSeleccionado = doctoresDisponibles.find((doctor) => identificadorDoctor(doctor) === doctorId);
  const turnoConsultorioSeleccionado = turnosFranja.find((turno) => turno.consultorio === consultorio);
  const citaEnConsultorioSeleccionado = turnoConsultorioSeleccionado
    ? citaConfirmadaParaTurno(citasDisponibles, turnoConsultorioSeleccionado)
    : citaConfirmadaEnConsultorio(citasDisponibles, fecha, hora, consultorio);

  useEffect(() => {
    if (!doctoresDisponibles.some((doctor) => identificadorDoctor(doctor) === doctorId)) {
      setDoctorId(identificadorDoctor(doctoresDisponibles[0]));
    }
  }, [doctoresDisponibles, doctorId]);

  async function guardarTurno(event) {
    event.preventDefault();
    if (!doctorSeleccionado || guardando || citaEnConsultorioSeleccionado) return;
    setGuardando(true);
    setError("");
    setAviso("");
    try {
      const doctorIdValido = identificadorDoctor(doctorSeleccionado);
      const fechaValida = typeof fecha === "string" ? fecha.trim() : "";
      const horaValida = typeof hora === "string" ? hora.trim() : "";
      if (!db || !doctorIdValido || !fechaValida || !horaValida) {
        throw new Error("Se requieren Firestore, doctor, fecha y hora para asignar el turno.");
      }
      const turnoId = `${doctorIdValido}-${fechaValida}_${horaValida}`;
      const turnoRef = doc(db, "agenda_medica", turnoId);
      const consultaAgenda = query(collection(db, "agenda_medica"), where("fecha", "==", fechaValida));
      const consultasCitas = ["fechaConfirmada", "fechaAsignada", "fechaCita", "fecha"].map((campo) =>
        query(collection(db, "citas_nutricionales"), where(campo, "==", fechaValida)),
      );
      const cuentaRef = doc(db, "usuarios", doctorIdValido);
      const especialistaId = typeof doctorSeleccionado.especialistaId === "string"
        && doctorSeleccionado.especialistaId.trim()
        ? doctorSeleccionado.especialistaId.trim()
        : doctorIdValido;
      const especialistaRef = doc(db, "cuerpo_medico", especialistaId);
      const actualizadoEn = new Date().toISOString();
      const payload = {
        activo: true,
        doctorId: doctorIdValido,
        doctorNombre: doctorSeleccionado.nombre || doctorSeleccionado.correo || "Doctor",
        especialidad: doctorSeleccionado.especialidad || doctorSeleccionado.cargoArea || "",
        consultorio,
        fecha: fechaValida,
        hora: horaValida,
        estado: "Disponible",
        citaId: "",
        pacienteNombre: "",
        pacienteUid: "",
        actualizadoEn,
      };
      const [turnoSnapshot, agendaSnapshot, cuentaSnapshot, especialistaSnapshot, ...citasSnapshots] = await Promise.all([
        getDoc(turnoRef),
        getDocs(consultaAgenda),
        getDoc(cuentaRef),
        getDoc(especialistaRef),
        ...consultasCitas.map((consulta) => getDocs(consulta)),
      ]);
      if (!cuentaSnapshot.exists() || cuentaSnapshot.data().activo === false) {
        throw new Error("El doctor seleccionado ya no está activo.");
      }
      if (especialistaSnapshot.exists() && especialistaSnapshot.data().activo !== true) {
        throw new Error("La especialidad del doctor ya no está activa.");
      }
      const asignaciones = agendaSnapshot.docs
        .map((registro) => ({ id: registro.id, ...registro.data() }))
        .filter((turno) => turno.fecha === fechaValida && turno.hora === horaValida && turno.activo !== false);
      const citasPorId = new Map();
      citasSnapshots.forEach((snapshot) => snapshot.docs.forEach((registro) => {
        citasPorId.set(registro.id, { id: registro.id, ...registro.data() });
      }));
      const citasDeFranja = [...citasPorId.values()].filter((cita) =>
        cita.estado === "Confirmada"
        && (cita.fechaConfirmada || cita.fechaAsignada || cita.fechaCita || cita.fecha) === fechaValida
        && (cita.horaConfirmada || cita.horaAsignada || cita.horaCita) === horaValida,
      );
      const citaActivaParaDoctor = citasDeFranja.some((cita) =>
        [cita.doctorId, cita.doctorAsignadoId, cita.especialistaId, cita.asignadoAUid]
          .includes(doctorIdValido),
      );
      if (citaActivaParaDoctor) {
        throw new Error("Este doctor ya tiene una cita Confirmada en esa fecha y hora.");
      }
      const turnoDoctorAnterior = asignaciones.filter((turno) =>
        turno.doctorId === doctorIdValido && turno.id !== turnoId,
      );
      const turnosSala = asignaciones.filter((turno) =>
        turno.consultorio === consultorio && turno.id !== turnoId,
      );
      if (turnoDoctorAnterior.length > 1) {
        throw new Error("El doctor tiene asignaciones duplicadas en ese horario. Corrige la agenda antes de continuar.");
      }
      if (turnosSala.length > 1) {
        throw new Error("El consultorio tiene asignaciones duplicadas en ese horario. Corrige la agenda antes de continuar.");
      }
      const citaConfirmadaEnConsultorio = citasDeFranja.some((cita) =>
        cita.consultorio === consultorio
        || turnosSala.some((turno) => citaConfirmadaParaTurno([cita], turno)),
      );
      if (citaConfirmadaEnConsultorio) {
        throw new Error("No se puede reasignar un consultorio mientras atiende una cita Confirmada.");
      }
      const turnoEnConsultorio = turnosSala[0];
      const citaConfirmadaEnSala = turnoEnConsultorio
        ? citaConfirmadaParaTurno(citasDeFranja, turnoEnConsultorio)
        : undefined;
      const citaConfirmadaEnTurnoDoctor = turnoDoctorAnterior[0]
        ? citaConfirmadaParaTurno(citasDeFranja, turnoDoctorAnterior[0])
        : undefined;
      const turnoExistente = turnoSnapshot.exists() ? turnoSnapshot.data() : null;
      if (turnoExistente
        && (turnoExistente.estado === "Confirmada" || turnoExistente.citaId)
        && citaConfirmadaParaTurno(citasDeFranja, {
          id: turnoId,
          fecha: fechaValida,
          hora: horaValida,
          doctorId: doctorIdValido,
          consultorio: turnoExistente.consultorio,
        })) {
        throw new Error("No se puede modificar un turno con una cita Confirmada.");
      }
      if (citaConfirmadaEnSala || citaConfirmadaEnTurnoDoctor) {
        throw new Error("No se puede modificar una asignación con una cita Confirmada.");
      }
      const turnosEliminados = new Set([
        ...turnoDoctorAnterior.map((turno) => turno.id),
        ...(turnoEnConsultorio && turnoEnConsultorio.doctorId !== doctorIdValido
          ? [turnoEnConsultorio.id]
          : []),
      ]);
      await setDoc(turnoRef, payload, { merge: true });
      onTurnoGuardado?.({ id: turnoId, ...payload });
      for (const id of turnosEliminados) {
        if (typeof id !== "string" || !id.trim()) {
          throw new Error("No se pudo identificar una asignación anterior para reasignar.");
        }
        await deleteDoc(obtenerReferenciaAgendaMedica(id));
        onTurnoEliminado?.(id);
      }
      setAviso(turnoConsultorioSeleccionado
        ? "Turno reasignado correctamente."
        : "Turno asignado correctamente.");
    } catch (errorGuardar) {
      setError(errorGuardar.message || "No se pudo asignar el turno.");
    } finally {
      setGuardando(false);
    }
  }

  async function liberarTurno(turno) {
    if (guardando) return;
    setGuardando(true);
    setError("");
    setAviso("");
    try {
      const turnoId = typeof turno?.id === "string" ? turno.id.trim() : "";
      if (!db || !turnoId) throw new Error("No se pudo identificar el turno que quieres liberar.");
      const turnoRef = obtenerReferenciaAgendaMedica(turnoId);
      const consultasCitas = ["fechaConfirmada", "fechaAsignada", "fechaCita", "fecha"].map((campo) =>
        query(collection(db, "citas_nutricionales"), where(campo, "==", fecha)),
      );
      const [turnoSnapshot, ...snapshotsCitas] = await Promise.all([
        getDoc(turnoRef),
        ...consultasCitas.map((consulta) => getDocs(consulta)),
      ]);
      if (!turnoSnapshot.exists()) throw new Error("El turno ya fue liberado.");
      const citasPorId = new Map();
      snapshotsCitas.forEach((snapshot) => snapshot.docs.forEach((registro) => {
        citasPorId.set(registro.id, { id: registro.id, ...registro.data() });
      }));
      const registroActual = { id: turnoSnapshot.id, ...turnoSnapshot.data() };
      const tieneCitaActiva = Boolean(citaConfirmadaParaTurno([...citasPorId.values()], registroActual));
      if (tieneCitaActiva) {
        throw new Error("No se puede liberar un consultorio con una cita Confirmada asociada.");
      }
      await deleteDoc(turnoRef);
      onTurnoEliminado?.(turnoId);
      setAviso("Turno liberado.");
    } catch (errorLiberacion) {
      setError(errorLiberacion.message || "No se pudo liberar el turno.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <VentanaGestion
      titulo={`Turnos médicos · ${fecha} · ${hora}`}
      cerrar={() => { if (!guardando) cerrar(); }}
      className="admin-doctor-turns-modal"
    >
      <form className="admin-doctor-turns-form" onSubmit={guardarTurno}>
        <label>Doctor activo
          <select value={doctorId} onChange={(event) => setDoctorId(event.target.value)} required disabled={!doctoresDisponibles.length}>
            <option value="">Selecciona un doctor</option>
            {doctoresDisponibles.map((doctor) => (
              <option value={identificadorDoctor(doctor)} key={identificadorDoctor(doctor)}>
                {textoDe(doctor.nombre, "Doctor")} · {textoDe(doctor.especialidad || doctor.cargoArea, "Especialidad no indicada")}
              </option>
            ))}
          </select>
        </label>
        <label>Consultorio
          <select value={consultorio} onChange={(event) => setConsultorio(event.target.value)} required>
            {[1, 2, 3, 4].map((numero) => (
              <option value={`Consultorio ${numero}`} key={numero}>Consultorio {numero}</option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          className="admin-action-button admin-primary-action"
          disabled={guardando || !doctoresDisponibles.length || Boolean(citaEnConsultorioSeleccionado)}
        >
          {guardando ? "Guardando…" : turnoConsultorioSeleccionado ? "Reasignar turno" : "Asignar turno"}
        </button>
      </form>
      {citaEnConsultorioSeleccionado && (
        <p className="admin-status">No se puede liberar ni reasignar mientras {textoDe(citaEnConsultorioSeleccionado.usuarioNombre || citaEnConsultorioSeleccionado.nombrePaciente, "el paciente")} tenga una cita Confirmada en este consultorio.</p>
      )}
      {error && <p className="admin-error" role="alert">{error}</p>}
      {aviso && <p className="admin-success" role="status">{aviso}</p>}
      <section className="admin-doctor-turns-assignments">
        <h3>Asignaciones existentes</h3>
        {!turnosFranja.length ? (
          <p className="admin-status">Sin turnos asignados.</p>
        ) : (
          <ul>
            {turnosFranja.map((turno) => {
              const citaEnCurso = citaConfirmadaParaTurno(citasDisponibles, turno);
              return (
                <li key={turno.id}>
                  <span className="admin-doctor-turn-details">
                    <span>
                      <strong>{textoDe(turno.consultorio, "Consultorio")}</strong>
                      {` · ${textoDe(turno.doctorNombre, "Doctor")} · ${textoDe(turno.especialidad, "Especialidad no indicada")}`}
                    </span>
                    <span className={`admin-doctor-turn-status${citaEnCurso ? " is-occupied" : " is-free"}`}>
                      {citaEnCurso
                        ? `En consulta · ${textoDe(citaEnCurso.usuarioNombre || citaEnCurso.nombrePaciente || citaEnCurso.pacienteNombre, "Paciente")}`
                        : "Desocupado"}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="admin-action-button"
                    onClick={() => liberarTurno(turno)}
                    disabled={guardando || Boolean(citaEnCurso)}
                  >
                    {guardando ? "Procesando…" : citaEnCurso ? "En consulta" : "Liberar"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </VentanaGestion>
  );
}

function CentroSaludPanel({
  esDirectorEnte, esMedico = false, uid = "", correoUsuario = "",
  especialistas, citas, doctores = [],
  turnosMedicos = { registros: [], cargando: false, error: false },
  onTurnoGuardado, onTurnoEliminado,
}) {
  const [fechaAgenda, setFechaAgenda] = useState(fechaHoyCR());
  const [franjaGestion, setFranjaGestion] = useState(null);
  const [aviso, setAviso] = useState(null);
  const citasAgenda = registrosDe(citas).filter((cita) => cita && typeof cita === "object");
  const turnosRegistros = registrosDe(turnosMedicos).filter((turno) => turno && typeof turno === "object");
  const especialistasRegistros = registrosDe(especialistas).filter((item) => item && typeof item === "object");
  const horasAgenda = Array.isArray(HORAS_AGENDA) ? HORAS_AGENDA : [];

  const especialistasVinculadosIds = new Set(
    especialistasRegistros.filter((item) => item.usuarioUid === uid).map((item) => item.id),
  );
  const citasPermitidas = esDirectorEnte
    ? citasAgenda
    : citasAgenda.filter((cita) =>
      coincideAsignadoCuenta(cita, uid, correoUsuario)
      || (!cita.asignadoAUid && !cita.asignadoACorreo && especialistasVinculadosIds.has(cita.doctorAsignadoId)));

  const fechasCitaAgenda = (cita) =>
    cita.fechaConfirmada || cita.fechaAsignada || cita.fechaCita || cita.fechaSolicitada || cita.fecha || "";
  const horasCitaAgenda = (cita) =>
    cita.horaConfirmada || cita.horaAsignada || cita.horaCita || cita.horaDesde || "";
  const turnosDelDia = turnosRegistros.filter((turno) =>
    turno.fecha === fechaAgenda && turno.activo !== false,
  );
  const turnosPorHora = new Map();
  turnosDelDia.forEach((turno) => {
    const turnosExistentes = turnosPorHora.get(turno.hora);
    turnosPorHora.set(turno.hora, [...(Array.isArray(turnosExistentes) ? turnosExistentes : []), turno]);
  });
  const citasProximasMedico = !esDirectorEnte && esMedico
    ? citasPermitidas
      .filter((cita) => !["Cancelada", "Expirada", "Completada"].includes(cita.estado))
      .sort((a, b) => `${fechasCitaAgenda(a)}T${horasCitaAgenda(a)}`.localeCompare(
        `${fechasCitaAgenda(b)}T${horasCitaAgenda(b)}`,
      ))
    : [];

  return (
    <section className="admin-card admin-health-panel">
      <div className="admin-section-heading">
        <div>
          <h2>{esDirectorEnte ? "Cuerpo Médico y Agenda" : "Agenda Médica"}</h2>
          <p>
            {esDirectorEnte
              ? "Administra especialistas, disponibilidad y citas por día."
              : "Consulta de tus citas médicas y nutricionales asignadas en modo de solo lectura."}
          </p>
        </div>
      </div>
      {aviso && <p className={aviso.error ? "admin-error" : "admin-success"} role={aviso.error ? "alert" : "status"}>{aviso.texto}</p>}

      <section className="admin-health-section">
        <h3>{esDirectorEnte ? "Agenda Médica" : "Mis Citas Programadas"}</h3>
        {esDirectorEnte && (
          <p className="admin-status">
            Selecciona una hora para asignar doctores activos a los consultorios disponibles.
          </p>
        )}
        <div className="admin-agenda-fields admin-dynamic-agenda-filters">
          <label>Día de agenda
            <input type="date" value={fechaAgenda} onChange={(event) => setFechaAgenda(event.target.value)} />
          </label>
        </div>
        {citas?.error || especialistas?.error || (esDirectorEnte && turnosMedicos?.error) ? (
          <p className="admin-status admin-error" role="alert">No se pudo cargar la agenda médica.</p>
        ) : citas?.cargando || especialistas?.cargando || (esDirectorEnte && turnosMedicos?.cargando) ? (
          <p className="admin-status" role="status">Cargando agenda médica…</p>
        ) : esDirectorEnte ? (
          <div className="admin-agenda-slot-grid admin-doctor-hours-grid">
            {horasAgenda.map((hora) => {
              const turnosDeLaHora = turnosPorHora.get(hora);
              const turnosHora = Array.isArray(turnosDeLaHora) ? turnosDeLaHora : [];
              const consultoriosAsignados = Math.min(4, new Set(turnosHora.map((turno) => turno.consultorio)).size);
              return (
                <button
                  type="button"
                  className="admin-agenda-slot admin-agenda-hour-slot"
                  key={hora}
                  onClick={() => setFranjaGestion({ fecha: fechaAgenda, hora })}
                  aria-label={`${hora}: ${consultoriosAsignados} de 4 consultorios asignados. Gestionar turnos.`}
                >
                  <span className="admin-agenda-hour-heading">
                    <strong>{hora}</strong>
                    <span>{consultoriosAsignados} / 4 consultorios</span>
                  </span>
                  {turnosHora.length ? (
                    <span className="admin-agenda-hour-assignments">
                      {turnosHora.map((turno) => {
                        const citaEnCurso = citaConfirmadaParaTurno(citasAgenda, turno);
                        const doctorAgenda = doctores.find((persona) => identificadorDoctor(persona) === turno.doctorId);
                        return (
                          <span className="admin-agenda-hour-assignment" key={turno.id}>
                            <span>
                              {textoDe(turno.consultorio, "Consultorio")}
                              {" · "}
                              {textoDe(
                                turno.doctorNombre
                                  || citaEnCurso?.doctorAsignadoNombre
                                  || citaEnCurso?.doctorNombre
                                  || citaEnCurso?.especialistaNombre
                                  || doctorAgenda?.nombre
                                  || doctorAgenda?.displayName
                                  || doctorAgenda?.correo,
                                "Doctor",
                              )}
                            </span>
                            <span className={`admin-doctor-turn-status${citaEnCurso ? " is-occupied" : " is-free"}`}>
                              {citaEnCurso
                                ? `En consulta · ${textoDe(citaEnCurso.usuarioNombre || citaEnCurso.nombrePaciente || citaEnCurso.pacienteNombre, "Paciente")}`
                                : "Desocupado"}
                            </span>
                          </span>
                        );
                      })}
                    </span>
                  ) : <span className="admin-agenda-hour-empty">Sin turnos asignados</span>}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="admin-status">No hay especialistas registrados para mostrar la agenda.</p>
        )}
        {!esDirectorEnte && esMedico && citasProximasMedico.length > 0 && (
          <div className="admin-agenda-unassigned">
            <h4>Todas tus citas activas asignadas</h4>
            <div className="admin-dynamic-agenda-list">
              {citasProximasMedico.map((cita) => {
                const doctor = especialistasRegistros.find((item) => item.id === cita.doctorAsignadoId);
                return (
                  <article className="admin-agenda-entry admin-dynamic-agenda-entry" key={cita.id}>
                    <strong>
                      {textoDe(cita.fechaAsignada || cita.fechaCita || cita.fecha, "Fecha pendiente")} · {textoDe(cita.horaAsignada || cita.horaCita, "Hora pendiente")}
                    </strong>
                    <span>{textoDe(cita.usuarioNombre || cita.nombrePaciente || cita.pacienteNombre, "Paciente")} · {textoDe(cita.tipoConsulta || cita.area, "Consulta")}</span>
                    <span>{textoDe(doctor?.especialidad || cita.doctorEspecialidad || cita.asignadoAArea, "Área de Salud")}</span>
                    <span className="admin-state is-proceso">{textoDe(cita.estado, "Pendiente")}</span>
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </section>
      {franjaGestion && esDirectorEnte && (
        <GestorTurnosMedicos
          fecha={franjaGestion.fecha}
          hora={franjaGestion.hora}
          doctores={doctores}
          turnos={turnosRegistros}
          citas={citasAgenda}
          cerrar={() => setFranjaGestion(null)}
          onTurnoGuardado={onTurnoGuardado}
          onTurnoEliminado={onTurnoEliminado}
        />
      )}
    </section>
  );
}

function PersonalAgendaPanel({
  rol, nombreEnte, uid, esDirectorEnte, correoUsuario, especialistas, citas, doctores, turnosMedicos,
  onTurnoGuardado, onTurnoEliminado,
}) {
  const [vista, setVista] = useState("personal");
  return (
    <div className="admin-personal-agenda">
      <nav className="admin-subtabs" aria-label="Personal y agenda">
        <button
          type="button"
          className={vista === "personal" ? "admin-subtab is-active" : "admin-subtab"}
          aria-pressed={vista === "personal"}
          onClick={() => setVista("personal")}
        >
          Personal del Ente
        </button>
        <button
          type="button"
          className={vista === "agenda" ? "admin-subtab is-active" : "admin-subtab"}
          aria-pressed={vista === "agenda"}
          onClick={() => setVista("agenda")}
        >
          Agenda Médica
        </button>
      </nav>
      {vista === "personal" ? (
        <CuentasDelEnte rol={rol} nombreEnte={nombreEnte} uid={uid} esDirectorEnte={esDirectorEnte} />
      ) : (
        <CentroSaludPanel
          esDirectorEnte={esDirectorEnte}
          uid={uid}
          correoUsuario={correoUsuario}
          especialistas={especialistas}
          citas={citas}
          doctores={doctores}
          turnosMedicos={turnosMedicos}
          onTurnoGuardado={onTurnoGuardado}
          onTurnoEliminado={onTurnoEliminado}
        />
      )}
    </div>
  );
}

function PrescripcionMedicaPanel({
  uid, correoUsuario = "", nombreEnte, responsable, perfilUsuario, rol, esDirectorEnte, esColaboradorEnte,
  citasAtencion = [], citasCargando = false, citasError = false,
  tramitesAtencion = [], tramitesCargando = false, tramitesError = false,
  medicamentos, usuarios, dependientes, fichas,
}) {
  const [pacienteUid, setPacienteUid] = useState("");
  const [propietarioId, setPropietarioId] = useState("");
  const [indicaciones, setIndicaciones] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [paginaPrescripciones, setPaginaPrescripciones] = useState(1);

  const estadosElegibles = ["En Revisión", "Confirmada", "Completada"];
  const usuariosPorId = new Map(usuarios.registros.map((usuario) => [usuario.id, usuario]));
  const usuariosPorCorreo = new Map(usuarios.registros
    .filter((usuario) => usuario.correo)
    .map((usuario) => [String(usuario.correo).trim().toLocaleLowerCase(), usuario]));
  const expedientesElegibles = [
    ...citasAtencion
      .filter((cita) => estadosElegibles.includes(cita.estado))
      .map((registro) => ({ ...registro, fuenteExpediente: "cita" })),
    ...(esDirectorEnte
      ? tramitesAtencion
        .filter((tramite) => estadosElegibles.includes(tramite.estado)
          && ["Salud", "Nutrición"].includes(tramite.area))
        .map((registro) => ({ ...registro, fuenteExpediente: "tramite" }))
      : []),
  ].sort((a, b) => milisegundosDe(marcaTiempoDe(b)) - milisegundosDe(marcaTiempoDe(a)));
  const expedientesPorPaciente = new Map();
  expedientesElegibles.forEach((expediente) => {
    if (esColaboradorEnte && !coincideAsignadoCuenta(expediente, uid, correoUsuario)) return;
    const ids = [
      expediente.usuarioId,
      expediente.userId,
      expediente.ciudadanoId,
      expediente.pacienteUid,
      expediente.titularUid,
      expediente.solicitanteUid,
    ].filter(Boolean);
    const correos = [
      expediente.correo,
      expediente.email,
      expediente.correoCiudadano,
      expediente.ciudadanoCorreo,
      expediente.emailCiudadano,
      expediente.correoSolicitante,
      expediente.solicitanteCorreo,
      expediente.correoUsuario,
    ].filter(Boolean);
    const usuario = ids.map((id) => usuariosPorId.get(String(id))).find(Boolean)
      || correos.map((correo) => usuariosPorCorreo.get(String(correo).trim().toLocaleLowerCase())).find(Boolean);
    if (!usuario || (usuario.rol || "ciudadano") !== "ciudadano") return;
    if (!expedientesPorPaciente.has(usuario.id)) expedientesPorPaciente.set(usuario.id, []);
    expedientesPorPaciente.get(usuario.id).push(expediente);
  });
  const ciudadanos = [...expedientesPorPaciente.entries()].map(([id, expedientes]) => {
    const citaAtencion = expedientes.find((expediente) => expediente.fuenteExpediente === "cita");
    const tramiteAtencion = expedientes.find((expediente) => expediente.fuenteExpediente === "tramite");
    const expedienteTratamiento = expedientes.find((expediente) =>
      expediente.doctorAsignadoNombre || expediente.doctorAsignado || expediente.asignadoANombre)
      || citaAtencion || tramiteAtencion;
    const cuenta = usuariosPorId.get(id);
    const nombreDoctor = primerTexto(expedienteTratamiento || {}, [
      "doctorAsignadoNombre", "doctorAsignado", "asignadoANombre",
    ]);
    return {
      ...cuenta,
      citaAtencion,
      tramiteAtencion,
      expedienteTratamiento,
      estadoAtencion: expedienteTratamiento?.estado || "",
      responsableAtencion: nombreDoctor || "",
    };
  });
  const adultosMayor = dependientes.registros.filter((persona) => persona.cuidadorUid === pacienteUid);
  const paciente = ciudadanos.find((usuario) => usuario.id === pacienteUid);
  const expedienteTratamiento = paciente?.expedienteTratamiento;
  const doctorTratante = expedienteTratamiento ? {
    id: expedienteTratamiento.doctorAsignadoId || expedienteTratamiento.asignadoAUid || "",
    uid: expedienteTratamiento.asignadoAUid || uid,
    nombre: primerTexto(expedienteTratamiento, ["doctorAsignadoNombre", "doctorAsignado", "asignadoANombre"])
      || (esColaboradorEnte ? perfilUsuario?.nombre || responsable.responsableNombre : ""),
    especialidad: expedienteTratamiento.doctorEspecialidad
      || expedienteTratamiento.especialidad
      || expedienteTratamiento.asignadoAArea
      || perfilUsuario?.cargoArea
      || "",
  } : null;
  const expedientesCargando = citasCargando || (esDirectorEnte && tramitesCargando);
  const expedientesError = citasError || (esDirectorEnte && tramitesError);
  const propietario = propietarioId === "personal"
    ? { id: pacienteUid, nombre: paciente?.nombre || "Paciente", tipo: "personal" }
    : adultosMayor.find((persona) => persona.id === propietarioId)
      ? {
        id: propietarioId,
        nombre: adultosMayor.find((persona) => persona.id === propietarioId).nombreCompleto,
        tipo: "adulto_mayor",
        alergiasNotas: adultosMayor.find((persona) => persona.id === propietarioId).alergiasNotas || "",
        cuidadorNombre: paciente?.nombre || "Titular responsable",
        cuidadorCorreo: paciente?.correo || "",
      }
      : null;
  const fichaPaciente = fichas.registros.find((ficha) => ficha.userId === pacienteUid || ficha.id === pacienteUid);
  const alergiasDestinatario = propietario?.tipo === "adulto_mayor"
    ? propietario.alergiasNotas || ""
    : fichaPaciente?.alergias || paciente?.alergias || "";
  const notasClinicasDestinatario = propietario?.tipo === "adulto_mayor"
    ? propietario.alergiasNotas || ""
    : fichaPaciente?.condiciones || paciente?.condiciones || paciente?.notasMedicas || "";
  const prescripcionesEmitidas = medicamentos.registros
    .filter((medicamento) => medicamento.origen === "institucional")
    .filter((medicamento) => esDirectorEnte
      || medicamento.prescritoPorUid === uid
      || coincideAsignadoCuenta(medicamento, uid, correoUsuario)
      || medicamento.responsableUid === uid)
    .sort((a, b) => milisegundosDe(b.fechaPrescripcion) - milisegundosDe(a.fechaPrescripcion));
  const paginasPrescripciones = Math.max(1, Math.ceil(prescripcionesEmitidas.length / ADMIN_CASES_PER_PAGE));
  const paginaPrescripcionesVisible = Math.min(paginaPrescripciones, paginasPrescripciones);
  const prescripcionesPagina = prescripcionesEmitidas.slice(
    (paginaPrescripcionesVisible - 1) * ADMIN_CASES_PER_PAGE,
    paginaPrescripcionesVisible * ADMIN_CASES_PER_PAGE,
  );

  useEffect(() => {
    if (paginaPrescripciones > paginasPrescripciones) setPaginaPrescripciones(paginasPrescripciones);
  }, [paginaPrescripciones, paginasPrescripciones]);

  async function enviarPrescripcion(event) {
    event.preventDefault();
    if (!propietario || guardando) return;
    if (!doctorTratante?.nombre) {
      setAviso({ error: true, texto: "El expediente seleccionado todavía no tiene un médico o funcionario asignado." });
      return;
    }
    const form = event.currentTarget;
    const datos = new FormData(form);
    setGuardando(true);
    setAviso(null);
    try {
      if (esColaboradorEnte) {
        const esCita = expedienteTratamiento?.fuenteExpediente === "cita";
        const coleccionExpediente = esCita ? "citas_nutricionales" : "tramites_comunidad";
        const expedienteActualSnapshot = await getDoc(doc(db, coleccionExpediente, expedienteTratamiento.id));
        if (!expedienteActualSnapshot.exists()) {
          throw new Error("El expediente ya no está disponible para prescripción.");
        }
        const expedienteActual = expedienteActualSnapshot.data();
        if (!coincideAsignadoCuenta(expedienteActual, uid, correoUsuario)
          || !estadosElegibles.includes(expedienteActual.estado)) {
          throw new Error("Solo puedes prescribir para un expediente activo asignado a tu cuenta.");
        }
      }
      const medicamentoId = await prescribirMedicamento({
        pacienteUid,
        propietarioId: propietario.id,
        propietarioNombre: propietario.nombre,
        tipoPropietario: propietario.tipo,
        cuidadorUid: pacienteUid,
        cuidadorNombre: propietario.cuidadorNombre || "",
        cuidadorCorreo: propietario.cuidadorCorreo || "",
        nombreMedicamento: String(datos.get("nombreMedicamento") || ""),
        dosis: `${String(datos.get("cantidadPorToma") || "")} ${String(datos.get("unidadDispensacion") || "")}`,
        unidadDispensacion: String(datos.get("unidadDispensacion") || ""),
        cantidadPorToma: datos.get("cantidadPorToma"),
        frecuencia: String(datos.get("frecuencia") || ""),
        cantidadAsignada: datos.get("cantidadAsignada"),
        fechaVencimiento: String(datos.get("fechaVencimiento") || ""),
        renovacionesPermitidas: datos.get("renovacionesPermitidas"),
        indicaciones,
        prescritoPor: doctorTratante.nombre,
        prescritoPorUid: doctorTratante.uid || uid,
        enteResponsable: nombreEnte,
      });
      await registrarTrazabilidadDocumento({
        coleccion: "medicamentos_usuario",
        id: medicamentoId,
        responsable,
        rol,
        estado: "Prescripción institucional registrada",
        observacion: `Prescripción de ${String(datos.get("nombreMedicamento") || "").trim()} para ${propietario.nombre}.`,
        tipoEvento: "prescripcion",
        doctorAsignado: doctorTratante,
        asignadoAOverride: expedienteTratamiento?.asignadoAUid ? {
          uid: expedienteTratamiento.asignadoAUid,
          nombre: expedienteTratamiento.asignadoANombre || doctorTratante.nombre,
          correo: expedienteTratamiento.asignadoACorreo || "",
          area: expedienteTratamiento.asignadoAArea || doctorTratante.especialidad,
        } : undefined,
      });
      form.reset();
      setPacienteUid("");
      setPropietarioId("");
      setIndicaciones("");
      setAviso({ texto: "Medicamento institucional asignado al botiquín del paciente." });
    } catch (error) {
      setAviso({ error: true, texto: error.message || "No se pudo asignar el medicamento." });
    } finally {
      setGuardando(false);
    }
  }

  return (
    <section className="admin-card admin-pharmacy-panel">
      <div className="admin-section-heading">
        <div>
          <h2>Prescripción Médica</h2>
          <p>Emite recetas oficiales directamente al botiquín del paciente o adulto mayor a cargo con verificación de alergias.</p>
        </div>
      </div>
      {aviso && <p className={aviso.error ? "admin-error" : "admin-success"} role={aviso.error ? "alert" : "status"}>{aviso.texto}</p>}
      <div className="admin-prescription-layout">
        <form className="admin-form admin-prescription-fields" onSubmit={enviarPrescripcion}>
          <label>Ciudadano titular
            <select value={pacienteUid} required disabled={expedientesCargando || !ciudadanos.length} onChange={(event) => {
              setPacienteUid(event.target.value);
              setPropietarioId("");
            }}>
              <option value="">Seleccionar ciudadano</option>
              {ciudadanos.map((ciudadano) => (
                <option key={ciudadano.id} value={ciudadano.id}>
                  {ciudadano.nombre || ciudadano.correo || ciudadano.id} · {ciudadano.correo || "Sin correo"} · {ciudadano.responsableAtencion || "Sin funcionario asignado"} · {ciudadano.estadoAtencion}
                </option>
              ))}
            </select>
          </label>
          {expedientesCargando && <p className="admin-status" role="status">Cargando ciudadanos con expedientes en atención…</p>}
          {expedientesError && <p className="admin-error" role="alert">No se pudieron cargar los expedientes para habilitar prescripciones.</p>}
          {!expedientesCargando && !expedientesError && !ciudadanos.length && (
            <p className="admin-status">No hay ciudadanos con expedientes asignados en En Revisión, Confirmada o Completada.</p>
          )}
          {doctorTratante && (
            <p className="admin-status">
              Médico o funcionario tratante: {doctorTratante.nombre || "Pendiente de asignación"}
              {doctorTratante.especialidad ? ` · ${doctorTratante.especialidad}` : ""}
            </p>
          )}
          <label>Destinatario
            <select value={propietarioId} required disabled={!pacienteUid} onChange={(event) => setPropietarioId(event.target.value)}>
              <option value="">Seleccionar destinatario</option>
              <option value="personal">Titular</option>
              {adultosMayor.map((persona) => (
                <option key={persona.id} value={persona.id}>{persona.nombreCompleto} · Adulto mayor</option>
              ))}
            </select>
          </label>
          {(propietario || adultosMayor.length > 0) && (
            <div className="admin-clinical-alert" role="status">
              {propietario && <strong>Seguridad clínica · {propietario.nombre}</strong>}
              {adultosMayor.map((persona) => (
                <span key={persona.id}>
                  Adulto mayor a cargo: {persona.nombreCompleto} · Titular responsable/cuidador: {paciente?.nombre || "Titular responsable"}
                  {paciente?.correo ? ` · ${paciente.correo}` : ""}
                </span>
              ))}
              {propietario && <span>Alergias: {alergiasDestinatario || "Sin alergias registradas"}</span>}
              {propietario && <span>Notas médicas: {notasClinicasDestinatario || "Sin notas médicas registradas"}</span>}
            </div>
          )}
          <label>Medicamento
            <input name="nombreMedicamento" maxLength={120} required />
          </label>
          <label>Unidad de dispensación
            <select name="unidadDispensacion" required defaultValue="tabletas">
              {UNIDADES_DISPENSACION.map((unidad) => <option key={unidad} value={unidad}>{unidad}</option>)}
            </select>
          </label>
          <label>Cantidad por toma
            <input name="cantidadPorToma" type="number" min="0.001" step="0.001" required />
          </label>
          <label>Frecuencia
            <input name="frecuencia" maxLength={100} required />
          </label>
          <label>Cantidad total entregada
            <input name="cantidadAsignada" type="number" min="0.001" step="0.001" required />
          </label>
          <label>Fecha de vencimiento
            <input name="fechaVencimiento" type="date" required />
          </label>
          <label>Renovaciones autorizadas
            <input name="renovacionesPermitidas" type="number" min="0" step="1" defaultValue="0" required />
          </label>
          <label>Indicaciones médicas
            <textarea name="indicaciones" rows={3} maxLength={300} value={indicaciones} onChange={(event) => setIndicaciones(event.target.value)} required />
            <span className={`admin-character-count${indicaciones.length > 270 ? " is-warning" : ""}`}>
              {indicaciones.length} / 300 caracteres
            </span>
          </label>
          <button type="submit" className="admin-action-button admin-primary-action" disabled={guardando || !propietario || !doctorTratante?.nombre}>
            {guardando ? "Asignando…" : "Prescribir medicamento"}
          </button>
        </form>
        <section className="admin-prescription-issued">
          <h3>Prescripciones emitidas</h3>
          {medicamentos.error ? <p className="admin-error" role="alert">No se pudieron cargar las prescripciones.</p>
            : prescripcionesEmitidas.length ? prescripcionesPagina.map((medicamento) => (
              <article className="admin-pharmacy-entry" key={medicamento.id}>
                <strong>{medicamento.nombre || medicamento.nombreMedicamento}</strong>
                <span>{medicamento.propietarioNombre || "Paciente"} · {medicamento.enteResponsable || nombreEnte}</span>
                {medicamento.tipoPropietario === "adulto_mayor" && (
                  <span>
                    Adulto mayor a cargo · Titular responsable/cuidador: {medicamento.cuidadorNombre || "No registrado"}
                    {medicamento.cuidadorCorreo ? ` · ${medicamento.cuidadorCorreo}` : ""}
                  </span>
                )}
                <span>{medicamento.cantidadDisponible ?? 0} {medicamento.unidadDispensacion || "unidades"} · {medicamento.frecuencia || "—"}</span>
                <span>Prescrito por: {medicamento.prescritoPor || "Cuerpo médico"} · Vence: {medicamento.fechaVencimiento || "Sin fecha"}</span>
              </article>
            )) : <p className="admin-status admin-empty-state">No hay prescripciones institucionales registradas.</p>}
          <AdminPaginacion
            pagina={paginaPrescripcionesVisible}
            paginas={paginasPrescripciones}
            total={prescripcionesEmitidas.length}
            porPagina={ADMIN_CASES_PER_PAGE}
            onChange={setPaginaPrescripciones}
            etiqueta="Paginación de prescripciones emitidas"
          />
        </section>
      </div>
    </section>
  );
}

function SupervisionFarmaceuticaPanel({
  uid, correoUsuario = "", nombreEnte, responsable, perfilUsuario, rol,
  esDirectorEnte, esFarmaceutico = false,
  medicamentos, solicitudes, usuarios,
}) {
  const [solicitudActiva, setSolicitudActiva] = useState(null);
  const [estadoReposicion, setEstadoReposicion] = useState("Aprobada");
  const [observacionReposicion, setObservacionReposicion] = useState("");
  const [archivo, setArchivo] = useState(null);
  const [gestionandoSolicitud, setGestionandoSolicitud] = useState(false);
  const [asignadoReposicionUid, setAsignadoReposicionUid] = useState("");
  const [aviso, setAviso] = useState(null);
  const [paginaMedicamentos, setPaginaMedicamentos] = useState(1);
  const [paginaSolicitudes, setPaginaSolicitudes] = useState(1);
  const [paginaResueltas, setPaginaResueltas] = useState(1);
  const [creandoSolicitudAlerta, setCreandoSolicitudAlerta] = useState("");
  const [alergiasReposicion, setAlergiasReposicion] = useState("");
  const [cargandoAlergiasReposicion, setCargandoAlergiasReposicion] = useState(false);
  const [errorAlergiasReposicion, setErrorAlergiasReposicion] = useState("");
  const [cantidadReponer, setCantidadReponer] = useState("30");
  const [fechaVencimientoNueva, setFechaVencimientoNueva] = useState("");
  const [medicamentoModal, setMedicamentoModal] = useState(null);
  const [inventarioFarmacia, setInventarioFarmacia] = useState(null);
  const [cargandoInventarioFarmacia, setCargandoInventarioFarmacia] = useState(false);

  const colaboradoresFarmacia = usuarios.registros
    .map(normalizarPerfilCuenta)
    .filter((cuenta) =>
      cuenta.rol === "admin_salud"
      && cuenta.nivelInstitucional === "colaborador"
      && esCuentaFarmacia(cuenta)
      && (cuenta.activo !== false || cuenta.id === solicitudActiva?.asignadoAUid));

  useEffect(() => {
    let activa = true;
    async function cargarAlergias() {
      if (!solicitudActiva) {
        setAlergiasReposicion("");
        setErrorAlergiasReposicion("");
        setCargandoAlergiasReposicion(false);
        return;
      }
      const pacienteUid = solicitudActiva.userId || solicitudActiva.cuidadorUid || "";
      if (!pacienteUid) {
        setErrorAlergiasReposicion("El expediente no identifica al paciente responsable.");
        setCargandoAlergiasReposicion(false);
        return;
      }
      setCargandoAlergiasReposicion(true);
      setErrorAlergiasReposicion("");
      try {
        let alergias = "";
        if (solicitudActiva.tipoPropietario === "adulto_mayor" && solicitudActiva.propietarioId) {
          const dependiente = await getDoc(doc(db, "dependientes_botiquin", solicitudActiva.propietarioId));
          if (!dependiente.exists() || dependiente.data().cuidadorUid !== pacienteUid) {
            throw new Error("No se pudieron verificar los antecedentes del adulto mayor.");
          }
          alergias = dependiente.data().alergiasNotas || "Sin alergias registradas.";
        } else {
          const ficha = await getDoc(doc(db, "fichas_emergencia", pacienteUid));
          if (ficha.exists()) {
            alergias = ficha.data().alergias || "Sin alergias registradas.";
          } else {
            const fichas = await getDocs(query(
              collection(db, "fichas_emergencia"),
              where("userId", "==", pacienteUid),
            ));
            alergias = fichas.docs[0]?.data().alergias || "Sin alergias registradas.";
          }
        }
        if (activa) setAlergiasReposicion(alergias);
      } catch (error) {
        if (activa) setErrorAlergiasReposicion(error.message || "No se pudieron cargar las alergias del paciente.");
      } finally {
        if (activa) setCargandoAlergiasReposicion(false);
      }
    }
    cargarAlergias();
    return () => { activa = false; };
  }, [solicitudActiva]);

  useEffect(() => {
    let activa = true;
    async function cargarDatosInventario() {
      if (!solicitudActiva) {
        setMedicamentoModal(null);
        setInventarioFarmacia(null);
        setCargandoInventarioFarmacia(false);
        return;
      }
      setCargandoInventarioFarmacia(true);
      try {
        let med = medicamentos.registros.find((item) => item.id === solicitudActiva.medicamentoId) || null;
        if (!med && solicitudActiva.medicamentoId) {
          const medSnap = await getDoc(doc(db, "medicamentos_usuario", solicitudActiva.medicamentoId));
          if (medSnap.exists()) med = { id: medSnap.id, ...medSnap.data() };
        }
        const nombreObjetivo = normalizarTexto(
          med?.nombre || med?.nombreMedicamento || solicitudActiva.nombreMedicamento || "",
        );
        let encontrado = null;
        if (nombreObjetivo) {
          for (const coleccionNombre of ["medicamentos_farmacia", "inventario_farmacia"]) {
            try {
              const snap = await getDocs(collection(db, coleccionNombre));
              const coincidencia = snap.docs
                .map((documento) => ({ id: documento.id, ...documento.data() }))
                .find((item) => normalizarTexto(
                  item.nombre || item.nombreMedicamento || item.medicamento,
                ) === nombreObjetivo);
              if (coincidencia) {
                const campoStock = ["stockDisponible", "cantidadDisponible", "stock", "cantidad"]
                  .find((campo) => coincidencia[campo] !== undefined) || "stockDisponible";
                encontrado = {
                  coleccion: coleccionNombre,
                  id: coincidencia.id,
                  campoStock,
                  stockDisponible: Number(coincidencia[campoStock] ?? 0),
                  nombre: coincidencia.nombre || coincidencia.nombreMedicamento || solicitudActiva.nombreMedicamento,
                };
                break;
              }
            } catch {
              encontrado = null;
            }
          }
        }
        if (activa) {
          setMedicamentoModal(med);
          setInventarioFarmacia(encontrado);
          const hoy = fechaHoyCR();
          const vencimientoActual = med?.fechaVencimiento && med.fechaVencimiento >= hoy
            ? med.fechaVencimiento
            : hoy;
          setFechaVencimientoNueva((actual) => actual || vencimientoActual);
        }
      } finally {
        if (activa) setCargandoInventarioFarmacia(false);
      }
    }
    cargarDatosInventario();
    return () => { activa = false; };
  }, [solicitudActiva, medicamentos.registros]);

  async function gestionarSolicitud(event) {
    event.preventDefault();
    if (!solicitudActiva || gestionandoSolicitud) return;
    const estado = estadoReposicion;
    const notaEscrita = observacionReposicion.trim();
    const observacion = notaEscrita || (
      estado === "Aprobada"
        ? "Reposición aprobada y entregada por Farmacia."
        : ""
    );
    if (!observacion || observacion.length > 300) {
      setAviso({ error: true, texto: "Escribe una nota de farmacia de hasta 300 caracteres." });
      return;
    }
    if (estado === "Cerrada" && !archivo) {
      setAviso({ error: true, texto: "Adjunta evidencia antes de cerrar la reposición." });
      return;
    }
    const cantidadNum = Number(cantidadReponer);
    if (estado === "Aprobada" && solicitudActiva.estado !== "Aprobada") {
      if (!Number.isFinite(cantidadNum) || cantidadNum <= 0) {
        setAviso({ error: true, texto: "Ingresa una cantidad a reponer mayor que cero." });
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaVencimientoNueva) || fechaVencimientoNueva < fechaHoyCR()) {
        setAviso({ error: true, texto: "Selecciona una nueva fecha de vencimiento válida a partir de hoy." });
        return;
      }
    }
    setGestionandoSolicitud(true);
    setAviso(null);
    try {
      const solicitudRef = doc(db, "solicitudes_reposicion", solicitudActiva.id);
      const solicitudSnapshot = await getDoc(solicitudRef);
      if (!solicitudSnapshot.exists()) throw new Error("La solicitud ya no está disponible.");
      let solicitudActual = solicitudSnapshot.data();
      const asignadaAlFarmaceutico = coincideAsignadoCuenta(solicitudActual, uid, correoUsuario);
      const puedeTomarPendiente = esFarmaceutico
        && solicitudActual.estado === "Pendiente"
        && !solicitudActual.asignadoAUid;
      if (!esDirectorEnte && (!esFarmaceutico || (!asignadaAlFarmaceutico && !puedeTomarPendiente))) {
        throw new Error("Solo puedes gestionar solicitudes de reposición asignadas a tu cuenta.");
      }
      const destinoReposicion = asignadoReposicionUid || solicitudActual.asignadoAUid || (esDirectorEnte ? uid : "");
      const cuentaDestino = colaboradoresFarmacia.find((cuenta) => cuenta.id === destinoReposicion);
      if (esDirectorEnte && destinoReposicion && destinoReposicion !== uid && (!cuentaDestino || cuentaDestino.activo === false)) {
        throw new Error("Selecciona un farmacéutico activo del Centro de Salud.");
      }
      if (esDirectorEnte && cuentaDestino && destinoReposicion !== (solicitudActual.asignadoAUid || "")) {
        const asignadoA = {
          uid: destinoReposicion,
          nombre: cuentaDestino.nombre || cuentaDestino.correo || "",
          correo: cuentaDestino.correo || "",
          area: cuentaDestino.cargoArea || "Farmacia",
        };
        await registrarAsignacionEnDocumento({
          coleccion: "solicitudes_reposicion",
          id: solicitudActiva.id,
          asignadoA,
          responsable,
          rol,
          uid,
        });
        solicitudActual = {
          ...solicitudActual,
          asignadoAUid: asignadoA?.uid || "",
          asignadoANombre: asignadoA?.nombre || "",
          asignadoACorreo: asignadoA?.correo || "",
          asignadoAArea: asignadoA?.area || "",
        };
      }
      const evidenciaUrl = archivo ? await subirImagen(archivo, "medicamentos") : "";
      const asignacionActual = solicitudActual.asignadoAUid
        ? {
          asignadoAUid: solicitudActual.asignadoAUid,
          asignadoANombre: solicitudActual.asignadoANombre || "",
          asignadoACorreo: solicitudActual.asignadoACorreo || "",
          asignadoAArea: solicitudActual.asignadoAArea || "Farmacia",
        }
        : {
          asignadoAUid: uid,
          asignadoANombre: perfilUsuario?.nombre || responsable.responsableNombre,
          asignadoACorreo: perfilUsuario?.correo || responsable.responsableCorreo,
          asignadoAArea: "Farmacia",
        };

      if (estado === "Aprobada" && solicitudActiva.estado !== "Aprobada") {
        if (!solicitudActiva.medicamentoId) {
          throw new Error("No se identificó el medicamento en el botiquín del paciente.");
        }
        if (inventarioFarmacia) {
          const invRef = doc(db, inventarioFarmacia.coleccion, inventarioFarmacia.id);
          const invSnap = await getDoc(invRef);
          if (invSnap.exists()) {
            const invData = invSnap.data();
            const stockInstitucionalActual = Number(invData[inventarioFarmacia.campoStock] ?? 0);
            if (stockInstitucionalActual < cantidadNum) {
              throw new Error(`Stock insuficiente en inventario institucional (${stockInstitucionalActual} disponibles).`);
            }
            const nuevoStockInstitucional = Math.max(0, Number((stockInstitucionalActual - cantidadNum).toFixed(3)));
            await updateDoc(invRef, {
              [inventarioFarmacia.campoStock]: nuevoStockInstitucional,
              actualizadoEn: serverTimestamp(),
            });
          }
        }

        const medicamentoRef = doc(db, "medicamentos_usuario", solicitudActiva.medicamentoId);
        const medicamentoSnap = await getDoc(medicamentoRef);
        if (!medicamentoSnap.exists()) {
          throw new Error("El registro del medicamento en el botiquín del paciente ya no existe.");
        }
        const medicamentoData = medicamentoSnap.data();
        const stockAnteriorPaciente = Number(medicamentoData.cantidadDisponible || 0);
        const stockNuevoPaciente = Number((stockAnteriorPaciente + cantidadNum).toFixed(3));
        const tieneControlRenovaciones = Object.prototype.hasOwnProperty.call(medicamentoData, "renovacionesRestantes");
        const restantes = Number(medicamentoData.renovacionesRestantes);
        const responsableNombre = responsable.responsableNombre || "Funcionario Institucional";
        const responsableUid = responsable.responsableUid || uid || "";
        const entrada = {
          estado: "Entregada",
          observacion,
          fecha: new Date().toISOString(),
          evidenciaUrl: evidenciaUrl || "",
          responsableNombre,
          responsableCorreo: responsable.responsableCorreo || "",
          responsableUid,
          enteResponsable: responsable.enteResponsable || nombreEnte || "",
          rolEnte: rol,
          tipoEvento: "reposicion",
          ...asignacionActual,
        };
        await updateDoc(medicamentoRef, {
          cantidadDisponible: stockNuevoPaciente,
          fechaVencimiento: fechaVencimientoNueva,
          ...(tieneControlRenovaciones && Number.isFinite(restantes) && restantes > 0
            ? { renovacionesRestantes: restantes - 1 }
            : {}),
          ...responsable,
          historial: [...(Array.isArray(medicamentoData.historial) ? medicamentoData.historial : []), entrada],
          actualizadoEn: serverTimestamp(),
        });

        await updateDoc(solicitudRef, {
          estado: "Entregada",
          observacion,
          cantidadAprobada: cantidadNum,
          fechaVencimientoNueva,
          evidenciaUrl: evidenciaUrl || solicitudActual.evidenciaUrl || "",
          gestionadoPor: responsableUid,
          responsableNombre,
          responsableCorreo: responsable.responsableCorreo || "",
          responsableUid,
          enteResponsable: responsable.enteResponsable || nombreEnte || "",
          rolEnte: rol,
          ...asignacionActual,
          aprobadaEn: serverTimestamp(),
          entregadaEn: serverTimestamp(),
          actualizadoEn: serverTimestamp(),
          historial: [...(Array.isArray(solicitudActual.historial) ? solicitudActual.historial : []), entrada],
        });

        const otrasPendientes = solicitudes.registros.filter((item) =>
          item.id !== solicitudActiva.id
          && item.medicamentoId === solicitudActiva.medicamentoId
          && ["Pendiente", "En Revisión", "Aprobada"].includes(item.estado || "Pendiente"));
        if (otrasPendientes.length) {
          await Promise.allSettled(otrasPendientes.map((item) =>
            updateDoc(doc(db, "solicitudes_reposicion", item.id), {
              estado: "Entregada",
              observacion,
              cantidadAprobada: cantidadNum,
              fechaVencimientoNueva,
              entregadaEn: serverTimestamp(),
              actualizadoEn: serverTimestamp(),
            }),
          ));
        }

        const pacienteUidNotif = solicitudActual.userId || solicitudActual.cuidadorUid || medicamentoData.userId || "";
        const nombreMed = medicamentoData.nombre || medicamentoData.nombreMedicamento || solicitudActual.nombreMedicamento || "Medicamento";
        await Promise.allSettled([
          addDoc(collection(db, "auditoria"), {
            modulo: "Farmacia y Reposiciones",
            coleccion: "solicitudes_reposicion",
            documentoId: solicitudActiva.id,
            medicamentoId: solicitudActiva.medicamentoId,
            nombreMedicamento: nombreMed,
            accion: "Reposición entregada",
            estado: "Entregada",
            cantidadEntregada: cantidadNum,
            fechaVencimientoNueva,
            pacienteUid: pacienteUidNotif,
            pacienteNombre: solicitudActual.propietarioNombre || medicamentoData.propietarioNombre || "",
            detalle: observacion,
            responsableUid,
            responsableNombre,
            responsableCorreo: responsable.responsableCorreo || "",
            creadoEn: serverTimestamp(),
          }),
          ...(pacienteUidNotif ? [addDoc(collection(db, "notificaciones"), {
            userId: pacienteUidNotif,
            usuarioId: pacienteUidNotif,
            tipo: "Medicamento",
            titulo: `Reposición aprobada y entregada: ${nombreMed}`,
            mensaje: `Se entregaron ${cantidadNum} ${solicitudActual.unidadDispensacion || "unidades"} con vencimiento ${fechaVencimientoNueva}. ${observacion}`,
            medicamentoId: solicitudActiva.medicamentoId,
            solicitudId: solicitudActiva.id,
            leida: false,
            creadoEn: serverTimestamp(),
          })] : []),
        ]);

        setSolicitudActiva(null);
        setObservacionReposicion("");
        setArchivo(null);
        setAviso({ texto: "Reposición entregada. Se actualizó el inventario y el botiquín del paciente." });
        return;
      }

      await gestionarReposicion({
        solicitudId: solicitudActiva.id,
        medicamentoId: solicitudActiva.medicamentoId,
        estado,
        observacion,
        evidenciaUrl,
        cantidadAprobada: cantidadReponer,
        uid: responsable.responsableUid,
        nombreEnte,
        responsable: { ...responsable, ...asignacionActual },
        rol,
        correoUsuario,
        esDirectorEnte,
        esFarmaceutico,
      });
      setSolicitudActiva(null);
      setObservacionReposicion("");
      setArchivo(null);
      setAviso({
        texto: estado === "Rechazada"
          ? "Reposición rechazada y archivada."
          : "Reposición cerrada con evidencia.",
      });
    } catch (error) {
      setAviso({ error: true, texto: error.message || "No se pudo actualizar la solicitud." });
    } finally {
      setGestionandoSolicitud(false);
    }
  }

  function abrirGestionReposicion(solicitud) {
    const medLocal = medicamentos.registros.find((item) => item.id === solicitud.medicamentoId) || null;
    const hoy = fechaHoyCR();
    const vencimientoInicial = medLocal?.fechaVencimiento && medLocal.fechaVencimiento >= hoy
      ? medLocal.fechaVencimiento
      : hoy;
    setSolicitudActiva(solicitud);
    setAsignadoReposicionUid(solicitud.asignadoAUid || (esFarmaceutico ? uid : ""));
    setEstadoReposicion(solicitud.estado === "Aprobada" ? "Cerrada" : "Aprobada");
    setCantidadReponer("30");
    setFechaVencimientoNueva(vencimientoInicial);
    setObservacionReposicion("");
    setArchivo(null);
    setAviso(null);
  }

  async function gestionarAlertaMedicamento(medicamento) {
    const solicitudExistente = solicitudes.registros.find((solicitud) =>
      solicitud.medicamentoId === medicamento.id
      && ["Pendiente", "En Revisión", "Aprobada"].includes(solicitud.estado || "Pendiente"));
    if (solicitudExistente) {
      abrirGestionReposicion(solicitudExistente);
      return;
    }

    setCreandoSolicitudAlerta(medicamento.id);
    setAviso(null);
    const solicitudRef = doc(db, "solicitudes_reposicion", `reposicion_${medicamento.id}`);
    const referenciaArchivada = doc(collection(db, "solicitudes_reposicion"));
    let solicitudCreada;
    try {
      await runTransaction(db, async (transaction) => {
        const [medicamentoSnapshot, solicitudSnapshot] = await Promise.all([
          transaction.get(doc(db, "medicamentos_usuario", medicamento.id)),
          transaction.get(solicitudRef),
        ]);
        if (!medicamentoSnapshot.exists()) {
          throw new Error("El medicamento ya no está disponible.");
        }
        const datosMedicamento = medicamentoSnapshot.data();
        const solicitudActual = solicitudSnapshot.exists() ? solicitudSnapshot.data() : null;
        if (["Pendiente", "En Revisión", "Aprobada"].includes(solicitudActual?.estado)) {
          solicitudCreada = { ...solicitudActual, id: solicitudRef.id };
          return;
        }
        if (solicitudActual) {
          transaction.set(referenciaArchivada, {
            ...solicitudActual,
            solicitudIdOriginal: solicitudRef.id,
            archivadaEn: serverTimestamp(),
          });
        }
        const userId = datosMedicamento.userId || datosMedicamento.usuarioId || datosMedicamento.cuidadorUid || "";
        const asignacionInicial = esFarmaceutico ? {
          asignadoAUid: uid,
          asignadoANombre: perfilUsuario?.nombre || responsable.responsableNombre,
          asignadoACorreo: perfilUsuario?.correo || correoUsuario,
          asignadoAArea: "Farmacia",
        } : {
          asignadoAUid: "",
          asignadoANombre: "",
          asignadoACorreo: "",
          asignadoAArea: "Farmacia",
        };
        solicitudCreada = {
          id: solicitudRef.id,
          medicamentoId: medicamento.id,
          nombreMedicamento: datosMedicamento.nombre || datosMedicamento.nombreMedicamento || "",
          cantidadSolicitada: Number(datosMedicamento.cantidadAsignada) > 0
            ? Number(datosMedicamento.cantidadAsignada)
            : 1,
          unidadDispensacion: datosMedicamento.unidadDispensacion || "unidades",
          userId,
          propietarioId: datosMedicamento.propietarioId || userId,
          propietarioNombre: datosMedicamento.propietarioNombre || "",
          tipoPropietario: datosMedicamento.tipoPropietario || "personal",
          cuidadorUid: datosMedicamento.cuidadorUid || userId,
          estado: "Pendiente",
          creadoEn: serverTimestamp(),
          actualizadoEn: serverTimestamp(),
          ...asignacionInicial,
        };
        transaction.set(solicitudRef, solicitudCreada);
      });
      abrirGestionReposicion(solicitudCreada);
    } catch (error) {
      setAviso({ error: true, texto: error.message || "No se pudo preparar la reposición del medicamento." });
    } finally {
      setCreandoSolicitudAlerta("");
    }
  }

  const medicamentosSupervision = [...medicamentos.registros]
    .sort((a, b) => Number(a.cantidadDisponible ?? 0) - Number(b.cantidadDisponible ?? 0));
  const fechaHoy = fechaHoyCR();
  const fechaLimiteVencimiento = new Date(`${fechaHoy}T00:00:00Z`);
  fechaLimiteVencimiento.setUTCDate(fechaLimiteVencimiento.getUTCDate() + 30);
  const fechaLimiteVencimientoISO = fechaLimiteVencimiento.toISOString().slice(0, 10);
  const alertasAtencion = medicamentosSupervision.filter((medicamento) =>
    Number(medicamento.cantidadDisponible) <= 5
    || Boolean(medicamento.fechaVencimiento && medicamento.fechaVencimiento <= fechaLimiteVencimientoISO));
  const solicitudesPendientes = solicitudes.registros.filter((solicitud) =>
    ["Pendiente", "En Revisión", "Aprobada"].includes(solicitud.estado || "Pendiente"));
  const solicitudesResueltas = solicitudes.registros.filter((solicitud) =>
    ["Rechazada", "Cerrada", "Entregada", "Atendida"].includes(solicitud.estado));
  const paginasMedicamentos = Math.max(1, Math.ceil(alertasAtencion.length / ADMIN_CASES_PER_PAGE));
  const paginasSolicitudes = Math.max(1, Math.ceil(solicitudesPendientes.length / ADMIN_CASES_PER_PAGE));
  const paginasResueltas = Math.max(1, Math.ceil(solicitudesResueltas.length / ADMIN_CASES_PER_PAGE));
  const paginaMedicamentosVisible = Math.min(paginaMedicamentos, paginasMedicamentos);
  const paginaSolicitudesVisible = Math.min(paginaSolicitudes, paginasSolicitudes);
  const paginaResueltasVisible = Math.min(paginaResueltas, paginasResueltas);
  const medicamentosPagina = alertasAtencion.slice((paginaMedicamentosVisible - 1) * ADMIN_CASES_PER_PAGE, paginaMedicamentosVisible * ADMIN_CASES_PER_PAGE);
  const solicitudesPagina = solicitudesPendientes.slice((paginaSolicitudesVisible - 1) * ADMIN_CASES_PER_PAGE, paginaSolicitudesVisible * ADMIN_CASES_PER_PAGE);
  const solicitudesResueltasPagina = solicitudesResueltas.slice((paginaResueltasVisible - 1) * ADMIN_CASES_PER_PAGE, paginaResueltasVisible * ADMIN_CASES_PER_PAGE);
  useEffect(() => {
    if (paginaMedicamentos > paginasMedicamentos) setPaginaMedicamentos(paginasMedicamentos);
    if (paginaSolicitudes > paginasSolicitudes) setPaginaSolicitudes(paginasSolicitudes);
    if (paginaResueltas > paginasResueltas) setPaginaResueltas(paginasResueltas);
  }, [
    paginaMedicamentos, paginaSolicitudes, paginaResueltas,
    paginasMedicamentos, paginasSolicitudes, paginasResueltas,
  ]);

  return (
    <section className="admin-card admin-pharmacy-panel">
      <div className="admin-section-heading">
        <div>
          <h2>Control de Reposiciones, Stock Crítico y Botiquín</h2>
          <p>Supervisión de solicitudes de reposición, alertas de stock crítico y medicamentos de ciudadanos y adultos mayores.</p>
        </div>
      </div>
      {aviso && <p className={aviso.error ? "admin-error" : "admin-success"} role={aviso.error ? "alert" : "status"}>{aviso.texto}</p>}

      {medicamentos.error || solicitudes.error ? (
        <p className="admin-status admin-error" role="alert">No se pudo cargar la supervisión farmacéutica.</p>
      ) : (
        <>
          <section className="admin-health-section">
            <div className="admin-section-heading">
              <h3>Alertas de stock crítico y botiquín de ciudadanos / adultos mayores</h3>
              <span className="admin-status">
                {alertasAtencion.length} requieren atención · stock ≤ 5 o vencimiento en 30 días
              </span>
            </div>
            {medicamentos.cargando ? (
              <p className="admin-status" role="status">Cargando botiquín y alertas…</p>
            ) : alertasAtencion.length ? (
              <div className="admin-pharmacy-list">
                {medicamentosPagina.map((medicamento) => {
                  const stockCritico = Number(medicamento.cantidadDisponible) <= 5;
                  const vencido = Boolean(medicamento.fechaVencimiento && medicamento.fechaVencimiento < fechaHoy);
                  const porVencer = Boolean(medicamento.fechaVencimiento
                    && medicamento.fechaVencimiento <= fechaLimiteVencimientoISO);
                  return (
                    <article className="admin-pharmacy-entry admin-pharmacy-inventory-entry" key={medicamento.id}>
                      <div className="admin-pharmacy-inventory-main">
                        <strong>{medicamento.nombre || medicamento.nombreMedicamento}</strong>
                        <span>
                          {medicamento.propietarioNombre || "Paciente"} · {medicamento.tipoPropietario === "adulto_mayor" ? "Adulto mayor a cargo" : "Titular"}
                        </span>
                        <span className="admin-pharmacy-alert-reason">
                          {stockCritico ? "Stock crítico" : ""}
                          {stockCritico && porVencer ? " · " : ""}
                          {porVencer ? vencido ? "Vencido" : "Por vencer" : ""}
                        </span>
                      </div>
                      <div className="admin-pharmacy-inventory-side">
                        <span className={stockCritico ? "admin-stock-critical" : "admin-stock-sufficient"}>
                          {medicamento.cantidadDisponible ?? 0} {medicamento.unidadDispensacion || "unidades"}
                        </span>
                        <span>Vence: {medicamento.fechaVencimiento || "Sin fecha"}</span>
                        <button
                          type="button"
                          className="admin-action-button admin-primary-action"
                          onClick={() => gestionarAlertaMedicamento(medicamento)}
                          disabled={Boolean(creandoSolicitudAlerta)}
                        >
                          {creandoSolicitudAlerta === medicamento.id
                            ? "Preparando…"
                            : "Asignar / atender reposición"}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : <p className="admin-status admin-empty-state">No hay medicamentos con stock bajo o próximos a vencer.</p>}
            <AdminPaginacion
              pagina={paginaMedicamentosVisible}
              paginas={paginasMedicamentos}
              total={medicamentosSupervision.length}
              porPagina={ADMIN_CASES_PER_PAGE}
              onChange={setPaginaMedicamentos}
              etiqueta="Paginación del inventario supervisado"
            />
          </section>

          <section className="admin-health-section">
            <h3>Solicitudes de reposición</h3>
            {solicitudes.cargando ? (
              <p className="admin-status" role="status">Cargando solicitudes de reposición…</p>
            ) : solicitudesPendientes.length ? (
              <div className="admin-pharmacy-list">
                {solicitudesPagina.map((solicitud) => {
                  return (
                    <article className="admin-pharmacy-entry" key={solicitud.id}>
                      <strong>{solicitud.nombreMedicamento || "Medicamento"}</strong>
                      <span>
                        {solicitud.propietarioNombre || "Paciente"} ({solicitud.tipoPropietario === "adulto_mayor" ? "Adulto mayor" : "Titular"}) · {solicitud.estado} · {solicitud.cantidadSolicitada} {solicitud.unidadDispensacion || "unidades"}
                      </span>
                      <span>
                        Asignado a: {solicitud.asignadoANombre || "Sin asignar"}
                        {solicitud.asignadoAArea ? ` · ${solicitud.asignadoAArea}` : ""}
                      </span>
                      {solicitud.observacion && <span>Observación: {solicitud.observacion}</span>}
                      {solicitud.evidenciaUrl && <a className="admin-evidence-link" href={solicitud.evidenciaUrl} target="_blank" rel="noreferrer">Ver evidencia</a>}
                      <button type="button" className="admin-action-button" onClick={() => abrirGestionReposicion(solicitud)}>
                        {solicitud.estado === "Aprobada" ? "Cerrar con evidencia" : "Gestionar solicitud"}
                      </button>
                    </article>
                  );
                })}
              </div>
            ) : <p className="admin-status">No hay solicitudes de reposición por gestionar.</p>}
            <AdminPaginacion
              pagina={paginaSolicitudesVisible}
              paginas={paginasSolicitudes}
              total={solicitudesPendientes.length}
              porPagina={ADMIN_CASES_PER_PAGE}
              onChange={setPaginaSolicitudes}
              etiqueta="Paginación de solicitudes de reposición"
            />
          </section>

          <section className="admin-health-section">
            <h3>Reposiciones resueltas</h3>
            {solicitudesResueltas.length ? (
              <div className="admin-pharmacy-list">
                {solicitudesResueltasPagina.map((solicitud) => (
                  <article className="admin-pharmacy-entry" key={solicitud.id}>
                    <strong>{solicitud.nombreMedicamento || "Medicamento"} · {solicitud.estado}</strong>
                    <span>{solicitud.propietarioNombre || "Paciente"} · {solicitud.cantidadAprobada ?? solicitud.cantidadSolicitada} {solicitud.unidadDispensacion || "unidades"}</span>
                    {solicitud.observacion && <span>Observación: {solicitud.observacion}</span>}
                    {solicitud.evidenciaUrl && <a className="admin-evidence-link" href={solicitud.evidenciaUrl} target="_blank" rel="noreferrer">Ver evidencia</a>}
                  </article>
                ))}
              </div>
            ) : <p className="admin-status">No hay reposiciones resueltas.</p>}
            <AdminPaginacion
              pagina={paginaResueltasVisible}
              paginas={paginasResueltas}
              total={solicitudesResueltas.length}
              porPagina={ADMIN_CASES_PER_PAGE}
              onChange={setPaginaResueltas}
              etiqueta="Paginación de reposiciones resueltas"
            />
          </section>
        </>
      )}

      {solicitudActiva && (
        <VentanaGestion titulo={`Reposición · ${solicitudActiva.nombreMedicamento}`} cerrar={() => {
          if (!gestionandoSolicitud) setSolicitudActiva(null);
        }}>
          <section className="admin-appointment-request">
            <h3>Datos para la gestión farmacéutica</h3>
            <div className="admin-pharmacy-modal-grid">
              <div className="admin-pharmacy-modal-item">
                <span>Paciente ({solicitudActiva.tipoPropietario === "adulto_mayor" ? "Adulto Mayor" : "Titular"})</span>
                <strong>{solicitudActiva.propietarioNombre || medicamentoModal?.propietarioNombre || "Paciente"}</strong>
              </div>
              <div className="admin-pharmacy-modal-item">
                <span>Medicamento</span>
                <strong>{medicamentoModal?.nombre || medicamentoModal?.nombreMedicamento || solicitudActiva.nombreMedicamento || "Medicamento"}</strong>
              </div>
              <div className="admin-pharmacy-modal-item">
                <span>Stock actual del paciente</span>
                <strong>
                  {medicamentoModal?.cantidadDisponible ?? "—"} {solicitudActiva.unidadDispensacion || medicamentoModal?.unidadDispensacion || "unidades"}
                </strong>
              </div>
              <div className="admin-pharmacy-modal-item">
                <span>Vencimiento actual</span>
                <strong>{medicamentoModal?.fechaVencimiento || "Sin fecha"}</strong>
              </div>
              <div className="admin-pharmacy-modal-item">
                <span>Stock en inventario de farmacia</span>
                <strong>
                  {cargandoInventarioFarmacia
                    ? "Consultando…"
                    : inventarioFarmacia
                      ? `${inventarioFarmacia.stockDisponible} ${solicitudActiva.unidadDispensacion || "unidades"}`
                      : "No registrado en catálogo"}
                </strong>
              </div>
              <div className="admin-pharmacy-modal-item">
                <span>Alergias registradas</span>
                <strong>{cargandoAlergiasReposicion ? "Cargando…" : alergiasReposicion || "Sin alergias registradas."}</strong>
              </div>
            </div>
            {errorAlergiasReposicion && <p className="admin-error" role="alert">{errorAlergiasReposicion}</p>}
          </section>
          <form className="admin-form" onSubmit={gestionarSolicitud}>
            <label>
              Asignar reposición a colaborador de Farmacia
              {!esDirectorEnte ? (
                <input value={`${perfilUsuario?.nombre || responsable.responsableNombre} · Farmacia`} readOnly />
              ) : (
                <select value={asignadoReposicionUid} onChange={(event) => setAsignadoReposicionUid(event.target.value)}>
                  <option value="">Atención directa / Sin asignar</option>
                  {solicitudActiva.asignadoAUid && !colaboradoresFarmacia.some((cuenta) => cuenta.id === solicitudActiva.asignadoAUid) && (
                    <option value={solicitudActiva.asignadoAUid} disabled>
                      {solicitudActiva.asignadoANombre || "Cuenta asignada"} · Cuenta no disponible
                    </option>
                  )}
                  {colaboradoresFarmacia.map((cuenta) => (
                    <option key={cuenta.id} value={cuenta.id}>
                      {cuenta.nombre || cuenta.correo} · {cuenta.cargoArea || "Farmacia"}
                    </option>
                  ))}
                </select>
              )}
            </label>
            {solicitudActiva.estado !== "Aprobada" && (
              <label>Acción
                <select value={estadoReposicion} onChange={(event) => setEstadoReposicion(event.target.value)}>
                  <option value="Aprobada">Aprobar y entregar reposición</option>
                  <option value="Rechazada">Rechazar reposición</option>
                </select>
              </label>
            )}
            {estadoReposicion === "Aprobada" && solicitudActiva.estado !== "Aprobada" && (
              <>
                <label>Cantidad a reponer / entregar ({solicitudActiva.unidadDispensacion || "unidades"})
                  <input
                    name="cantidadAprobada"
                    type="number"
                    min="0.001"
                    step="0.001"
                    value={cantidadReponer}
                    onChange={(event) => setCantidadReponer(event.target.value)}
                    required
                  />
                </label>
                <label>Nueva fecha de vencimiento
                  <input
                    name="fechaVencimientoNueva"
                    type="date"
                    min={fechaHoyCR()}
                    value={fechaVencimientoNueva}
                    onChange={(event) => setFechaVencimientoNueva(event.target.value)}
                    required
                  />
                </label>
              </>
            )}
            <label>Nota de farmacia
              <textarea
                name="observacion"
                rows={2}
                maxLength={300}
                value={observacionReposicion}
                onChange={(event) => setObservacionReposicion(event.target.value)}
                required={estadoReposicion !== "Aprobada"}
              />
              <span className={`admin-character-count${observacionReposicion.length > 270 ? " is-warning" : ""}`}>
                {observacionReposicion.length} / 300 caracteres
              </span>
            </label>
            {estadoReposicion === "Cerrada" && (
              <label>Evidencia de entrega
                <input type="file" accept="image/*" required onChange={(event) => setArchivo(event.target.files?.[0] || null)} />
              </label>
            )}
            {estadoReposicion === "Aprobada" && solicitudActiva.estado !== "Aprobada" && <p className="admin-status">Al confirmar se suma la cantidad al botiquín del paciente, se actualiza la fecha de vencimiento y se descuenta del inventario institucional si aplica.</p>}
            {estadoReposicion === "Rechazada" && <p className="admin-status">El inventario del paciente no se modificará.</p>}
            <button type="submit" className="admin-action-button admin-primary-action" disabled={gestionandoSolicitud || cargandoAlergiasReposicion || cargandoInventarioFarmacia || Boolean(errorAlergiasReposicion)}>
              {gestionandoSolicitud ? "Guardando…" : estadoReposicion === "Aprobada" ? "Confirmar entrega" : estadoReposicion === "Rechazada" ? "Rechazar reposición" : "Cerrar reposición"}
            </button>
          </form>
        </VentanaGestion>
      )}
    </section>
  );
}

function GestionAsignacionCita({ cita, doctores, turnosMedicos = [], responsable, cerrar, completada }) {
  const doctorInicial = doctores.find((persona) => [
    cita.doctorAsignadoId, cita.doctorId, cita.especialistaId, cita.asignadoAUid,
  ].includes(persona.id))?.id || "";
  const [doctorUid, setDoctorUid] = useState(doctorInicial);
  const [fecha, setFecha] = useState(cita.fechaConfirmada || cita.fechaAsignada || cita.fecha || cita.fechaCita || fechaHoyCR());
  const [hora, setHora] = useState(cita.horaConfirmada || cita.horaAsignada || cita.horaCita || "");
  const [estado, setEstado] = useState(cita.estado || "Pendiente");
  const [observacionInterna, setObservacionInterna] = useState("");
  const [mensajePaciente, setMensajePaciente] = useState("");
  const [reagendando, setReagendando] = useState(false);
  const [archivo, setArchivo] = useState(null);
  const [vistaPrevia, setVistaPrevia] = useState("");
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const doctor = doctores.find((persona) => persona.id === doctorUid);
  const turnoSeleccionado = turnosMedicos.find((turno) =>
    turno.fecha === fecha
    && turno.hora === hora
    && turno.doctorId === doctorUid
    && turno.activo !== false,
  );
  const turnosFranja = turnosMedicos.filter((turno) =>
    turno.fecha === fecha && turno.hora === hora && turno.activo !== false,
  );
  const doctoresOrdenados = [...doctores].sort((a, b) => {
    const tieneTurnoA = turnosFranja.some((turno) => turno.doctorId === a.id);
    const tieneTurnoB = turnosFranja.some((turno) => turno.doctorId === b.id);
    return Number(tieneTurnoB) - Number(tieneTurnoA)
      || String(a.nombre || "").localeCompare(String(b.nombre || ""), "es");
  });
  const requiereAsignacion = estado === "Confirmada";
  const estadosDisponibles = [
    ...new Set([
      cita.estado || "Pendiente",
      ...(TRANSICIONES_CITA_DIRECTOR[normalizarTexto(cita.estado || "Pendiente")] || []),
    ]),
  ];
  const evidenciaExistente = cita.evidenciaUrl || cita.evidenciaInstitucionalUrl || cita.evidenciaClinicaUrl || "";

  useEffect(() => {
    if (!archivo) {
      setVistaPrevia("");
      return undefined;
    }
    const url = URL.createObjectURL(archivo);
    setVistaPrevia(url);
    return () => URL.revokeObjectURL(url);
  }, [archivo]);

  async function guardarAsignacion(event) {
    event.preventDefault();
    if (guardando) return;
    setError("");
    const citaId = [cita.id, cita.citaId]
      .find((identificador) => typeof identificador === "string" && identificador.trim())
      || "";
    const doctorIdValido = typeof doctor?.id === "string" && doctor.id.trim()
      ? doctor.id
      : "";
    if (!db || !citaId) {
      setError(!db
        ? "Firestore no está disponible. Intenta de nuevo más tarde."
        : "No se pudo identificar la cita. Cierra y vuelve a abrir el expediente.");
      return;
    }
    const notaInternaTexto = observacionInterna.trim();
    const mensajePacienteTexto = mensajePaciente.trim();
    if (notaInternaTexto.length > 300 || mensajePacienteTexto.length > 300) {
      setError("Respeta el máximo de 300 caracteres en ambas notas.");
      return;
    }
    const notaInternaFinal = notaInternaTexto || (
      estado === "En Revisión"
        ? "Caso escalado a revisión institucional."
        : estado === "Confirmada"
          ? "Cita confirmada con especialista asignado."
          : estado === "Rechazada"
            ? "Solicitud rechazada por el Centro de Salud."
            : "Gestión institucional registrada."
    );
    const mensajePacienteFinal = mensajePacienteTexto || (
      estado === "En Revisión"
        ? "Tu solicitud fue escalada a revisión institucional mientras verificamos disponibilidad."
        : estado === "Confirmada"
          ? "Tu cita ha sido confirmada con el especialista asignado."
          : ""
    );
    const [anio, mes, dia] = fecha.split("-").map(Number);
    const fechaInterpretada = new Date(Date.UTC(anio, mes - 1, dia));
    const fechaValida = /^\d{4}-\d{2}-\d{2}$/.test(fecha)
      && fechaInterpretada.getUTCFullYear() === anio
      && fechaInterpretada.getUTCMonth() === mes - 1
      && fechaInterpretada.getUTCDate() === dia;
    if (requiereAsignacion && (!doctor || doctor.activo === false || !fechaValida
      || fecha < fechaHoyCR() || !HORAS_AGENDA.includes(hora))) {
      setError("Para confirmar selecciona un especialista activo, una fecha válida y una hora entre 08:00 y 16:00.");
      return;
    }
    if (requiereAsignacion && !doctorIdValido) {
      setError("Selecciona un especialista médico válido antes de confirmar la cita.");
      return;
    }
    if (reagendando && cita.estado === "Confirmada"
      && fecha === (cita.fechaAsignada || cita.fechaCita || cita.fecha)
      && hora === (cita.horaAsignada || cita.horaCita)
      && doctorUid === (cita.doctorAsignadoId || cita.asignadoAUid)) {
      setError("Selecciona una fecha, hora o especialista diferente para reagendar.");
      return;
    }

    setGuardando(true);
    setError("");
    try {
      const evidenciaUrl = archivo ? await subirImagen(archivo, "nutricion") : "";
      const citaRef = doc(db, "citas_nutricionales", citaId);
      const agendaDestinoIdBase = requiereAsignacion
        ? crearIdAgendaMedica(doctorIdValido, fecha, hora)
        : "";
      if (requiereAsignacion && !agendaDestinoIdBase) {
        throw new Error("Se requieren un especialista, una fecha y una hora válidos para crear el turno.");
      }
      const agendaFechaSnapshot = requiereAsignacion
        ? await getDocs(query(collection(db, "agenda_medica"), where("fecha", "==", fecha)))
        : null;
      const turnoExistenteAgenda = requiereAsignacion
        ? (agendaFechaSnapshot?.docs || [])
          .map((documento) => ({ id: documento.id, ...documento.data() }))
          .find((turno) =>
            turno.activo !== false
            && turno.hora === hora
            && (turno.id === agendaDestinoIdBase || turno.doctorId === doctorIdValido),
          ) || null
        : null;
      const agendaDestinoId = turnoExistenteAgenda?.id || agendaDestinoIdBase;
      const agendaDestinoRef = requiereAsignacion
        ? doc(db, "agenda_medica", agendaDestinoId)
        : null;
      const agendaAnteriorId = obtenerIdAgendaMedicaDeCita(cita);
      const agendaAnteriorRef = agendaAnteriorId && agendaAnteriorId !== agendaDestinoId
        ? obtenerReferenciaAgendaMedica(agendaAnteriorId)
        : null;
      const consultasCitas = requiereAsignacion
        ? ["fechaConfirmada", "fechaAsignada", "fechaCita", "fecha"].map((campo) =>
          query(collection(db, "citas_nutricionales"), where(campo, "==", fecha)),
        )
        : [];
      const citasFechaSnapshots = await Promise.all(consultasCitas.map((consulta) => getDocs(consulta)));
      let consultorioAsignado = "";

      await runTransaction(db, async (transaction) => {
        const citaSnapshot = await transaction.get(citaRef);
        if (!citaSnapshot.exists()) throw new Error("La cita ya no está disponible.");
        const actual = citaSnapshot.data();
        const estadoActual = actual.estado || "Pendiente";
        if (estadoActual !== (cita.estado || "Pendiente")) {
          throw new Error("La cita cambió mientras la gestionabas. Actualiza la bandeja.");
        }
        const transicionesPermitidas = TRANSICIONES_CITA_DIRECTOR[normalizarTexto(estadoActual)] || [];
        if (estado !== estadoActual && !transicionesPermitidas.includes(estado)) {
          throw new Error("La cita no puede avanzar a ese estado desde su etapa actual.");
        }
        if (estadoActual === "Pendiente" && Number(actual.expiraEn) > 0 && Number(actual.expiraEn) <= Date.now()) {
          throw new Error("La solicitud venció y ya no se puede gestionar.");
        }

        let doctorSnapshot = null;
        let especialistaSnapshot = null;
        let agendaSnapshot = null;
        let agendaAnteriorSnapshot = null;
        if (requiereAsignacion) {
          const especialistaId = typeof doctor.especialistaId === "string" && doctor.especialistaId.trim()
            ? doctor.especialistaId
            : doctorIdValido;
          const doctorRef = doc(db, "usuarios", doctorIdValido);
          const especialistaRef = doc(db, "cuerpo_medico", especialistaId);
          [doctorSnapshot, especialistaSnapshot, agendaSnapshot] = await Promise.all([
            transaction.get(doctorRef),
            transaction.get(especialistaRef),
            transaction.get(agendaDestinoRef),
          ]);
          if (agendaAnteriorRef) agendaAnteriorSnapshot = await transaction.get(agendaAnteriorRef);
          if (!doctorSnapshot.exists()) throw new Error("La cuenta médica seleccionada ya no está disponible.");
          const perfilDoctor = normalizarPerfilCuenta({ id: doctorIdValido, ...doctorSnapshot.data() });
          if (perfilDoctor.activo === false || !esCuentaMedica(perfilDoctor)) {
            throw new Error("Solo se pueden asignar citas a personal médico activo.");
          }
          if (especialistaSnapshot.exists() && especialistaSnapshot.data().activo !== true) {
            throw new Error("El especialista fue desactivado y ya no puede recibir citas.");
          }
          const turnoActual = agendaSnapshot.exists()
            ? { id: agendaDestinoId, ...agendaSnapshot.data() }
            : null;
          if (turnoSeleccionado && (!turnoActual
            || turnoActual.id !== turnoSeleccionado.id
            || turnoActual.consultorio !== turnoSeleccionado.consultorio)) {
            throw new Error("El turno cambió mientras gestionabas la cita. Actualiza la bandeja.");
          }
          if (turnoActual?.activo !== false
            && turnoActual
            && (!["disponible", "confirmada", "ocupado"].includes(normalizarTexto(turnoActual.estado))
              || (["confirmada", "ocupado"].includes(normalizarTexto(turnoActual.estado))
                && turnoActual.citaId && turnoActual.citaId !== citaId))) {
            throw new Error("Ese turno médico ya está ocupado.");
          }
          const citasPorId = new Map();
          citasFechaSnapshots.forEach((snapshot) => snapshot.docs.forEach((documento) => {
            citasPorId.set(documento.id, { id: documento.id, ...documento.data() });
          }));
          const citasActivas = [...citasPorId.values()].filter((otra) => {
            if (otra.id === citaId || otra.estado !== "Confirmada") return false;
            const fechaOtra = otra.fechaConfirmada || otra.fechaAsignada || otra.fechaCita || otra.fecha;
            const horaOtra = otra.horaConfirmada || otra.horaAsignada || otra.horaCita;
            return fechaOtra === fecha && horaOtra === hora;
          });
          const doctorOcupado = citasActivas.some((otra) =>
            [otra.doctorId, otra.doctorAsignadoId, otra.especialistaId, otra.asignadoAUid].includes(doctorIdValido),
          );
          if (doctorOcupado) throw new Error("Ese especialista ya tiene una cita activa en esa fecha y hora.");
          const turnosActivosDeFranja = (agendaFechaSnapshot?.docs || [])
            .map((documento) => ({ id: documento.id, ...documento.data() }))
            .filter((turno) => turno.id !== agendaDestinoId
              && turno.fecha === fecha
              && turno.hora === hora
              && turno.activo !== false);
          const otraAsignacionDeDoctor = turnosActivosDeFranja.some((turno) =>
            turno.doctorId === doctorIdValido,
          );
          if (otraAsignacionDeDoctor) {
            throw new Error("Ese doctor ya tiene otro turno asignado en esa fecha y hora.");
          }
          const consultoriosOcupados = new Set([
            ...turnosActivosDeFranja.map((turno) => turno.consultorio),
            ...citasActivas.map((otra) => otra.consultorio),
          ].filter(Boolean));
          const consultoriosDisponibles = ["Consultorio 1", "Consultorio 2", "Consultorio 3", "Consultorio 4"];
          consultorioAsignado = turnoActual?.activo !== false
            && consultoriosDisponibles.includes(turnoActual?.consultorio)
            ? turnoActual.consultorio
            : "";
          if (!consultorioAsignado) {
            consultorioAsignado = consultoriosDisponibles
              .find((consultorio) => !consultoriosOcupados.has(consultorio)) || "";
          }
          if (!consultorioAsignado) {
            throw new Error("No hay consultorios disponibles para esa fecha y hora.");
          }
          if (consultoriosOcupados.has(consultorioAsignado)) {
            throw new Error("Ese consultorio ya está ocupado en esa fecha y hora.");
          }
          if (turnosActivosDeFranja.some((turno) => turno.consultorio === consultorioAsignado)) {
            throw new Error("Ese consultorio ya está asignado a otro doctor en esa fecha y hora.");
          }
          if (citasActivas.some((otra) => otra.consultorio === consultorioAsignado)) {
            throw new Error("Ese consultorio ya tiene una cita activa en esa fecha y hora.");
          }
        } else if (agendaAnteriorRef) {
          agendaAnteriorSnapshot = await transaction.get(agendaAnteriorRef);
        }

        const doctorGuardado = (requiereAsignacion && doctor ? {
          ...doctor,
          id: doctorIdValido,
          cargoArea: doctor.especialidad || doctor.cargoArea || "",
        } : null) || (actual.doctorAsignadoId ? {
          id: actual.doctorAsignadoId,
          nombre: actual.doctorAsignadoNombre || actual.doctorAsignado || "",
          cargoArea: actual.doctorEspecialidad || actual.asignadoAArea || "",
        } : null);
        const huboReagendamiento = estadoActual === "Confirmada" && requiereAsignacion
          && (fecha !== (actual.fechaAsignada || actual.fechaCita || actual.fecha)
            || hora !== (actual.horaAsignada || actual.horaCita)
            || doctorGuardado?.id !== (actual.doctorAsignadoId || actual.asignadoAUid));
        const fechaAnterior = actual.fechaAsignada || actual.fechaCita || actual.fecha || "sin fecha";
        const horaAnterior = actual.horaAsignada || actual.horaCita || "sin hora";
        const evento = {
          estado,
          observacion: huboReagendamiento
            ? `Cita reagendada de ${fechaAnterior} ${horaAnterior} a ${fecha} ${hora}. ${notaInternaFinal}`
            : notaInternaFinal,
          observacionPaciente: mensajePacienteFinal,
          fecha: new Date().toISOString(),
          responsableUid: responsable.responsableUid,
          responsableNombre: responsable.responsableNombre,
          responsableCorreo: responsable.responsableCorreo,
          responsableCargo: responsable.responsableCargo,
          doctorAsignadoId: doctorGuardado?.id || "",
          doctorAsignadoNombre: doctorGuardado?.nombre || "",
          doctorEspecialidad: doctorGuardado?.cargoArea || "",
          consultorio: requiereAsignacion ? consultorioAsignado : actual.consultorio || "",
          evidenciaUrl,
          tipoEvento: huboReagendamiento ? "reagendamiento_director" : "gestion_director",
          ...(huboReagendamiento ? {
            fechaAnterior,
            horaAnterior,
            fechaNueva: fecha,
            horaNueva: hora,
          } : {}),
        };
        const actualizacion = {
          estado,
          observacionTecnica: notaInternaFinal,
          observacionPaciente: mensajePacienteFinal,
          mensajePaciente: mensajePacienteFinal,
          indicacionesSeguimiento: mensajePacienteFinal,
          actualizadoEn: serverTimestamp(),
          historial: [...historialComoArray(actual.historial), evento],
        };
        if (requiereAsignacion && doctor) {
          actualizacion.doctorId = doctorIdValido;
          actualizacion.doctorNombre = doctor.nombre || doctor.correo;
          actualizacion.especialistaId = doctorIdValido;
          actualizacion.especialistaNombre = doctor.nombre || doctor.correo;
          actualizacion.doctorAsignadoId = doctorIdValido;
          actualizacion.doctorAsignadoNombre = doctor.nombre || doctor.correo;
          actualizacion.doctorAsignado = doctor.nombre || doctor.correo;
          actualizacion.doctorEspecialidad = doctor.especialidad || doctor.cargoArea || "";
          actualizacion.consultorio = consultorioAsignado;
          actualizacion.turnoMedicoId = agendaDestinoId;
          actualizacion.asignadoAUid = doctorIdValido;
          actualizacion.asignadoANombre = doctor.nombre || doctor.correo;
          actualizacion.asignadoACorreo = doctor.correo || "";
          actualizacion.asignadoAArea = doctor.especialidad || doctor.cargoArea || "";
        }
        if (requiereAsignacion) {
          actualizacion.fechaConfirmada = fecha;
          actualizacion.fechaAsignada = fecha;
          actualizacion.horaConfirmada = hora;
          actualizacion.horaAsignada = hora;
          actualizacion.fechaCita = fecha;
          actualizacion.horaCita = hora;
          actualizacion.agendaMedicaId = agendaDestinoId;
        }
        if (evidenciaUrl) {
          actualizacion.evidenciaUrl = evidenciaUrl;
          actualizacion.evidenciaInstitucionalUrl = evidenciaUrl;
        }
        if (estado === "Finalizada") actualizacion.finalizadaEn = serverTimestamp();
        transaction.update(citaRef, actualizacion);

        if (agendaDestinoRef) {
          transaction.set(agendaDestinoRef, {
            activo: true,
            doctorId: doctorIdValido,
            doctorNombre: doctor.nombre || doctor.correo,
            especialidad: doctor.especialidad || doctor.cargoArea || "",
            consultorio: consultorioAsignado,
            fecha,
            hora,
            estado: "Ocupado",
            citaId,
            pacienteUid: actual.usuarioId || actual.userId || "",
            pacienteNombre: actual.usuarioNombre || actual.nombrePaciente || "",
            actualizadoEn: new Date().toISOString(),
            ...(!agendaSnapshot.exists() ? { creadoEn: serverTimestamp() } : {}),
          }, { merge: true });
        }
        if (agendaAnteriorRef && agendaAnteriorSnapshot?.exists()) {
          transaction.set(agendaAnteriorRef, camposAgendaDisponible(), { merge: true });
        }
      });
      const pacienteUidNotif = cita.usuarioId || cita.userId || "";
      await Promise.allSettled([
        addDoc(collection(db, "auditoria"), {
          modulo: "Citas y Consultas",
          coleccion: "citas_nutricionales",
          documentoId: citaId,
          accion: `Cita ${estado}`,
          estado,
          pacienteUid: pacienteUidNotif,
          pacienteNombre: cita.usuarioNombre || cita.nombrePaciente || "",
          doctorId: requiereAsignacion ? doctorIdValido : "",
          doctorNombre: requiereAsignacion ? (doctor?.nombre || doctor?.correo || "") : "",
          consultorio: requiereAsignacion ? consultorioAsignado : "",
          fechaConfirmada: requiereAsignacion ? fecha : "",
          horaConfirmada: requiereAsignacion ? hora : "",
          detalle: notaInternaFinal,
          responsableUid: responsable.responsableUid || "",
          responsableNombre: responsable.responsableNombre || "",
          responsableCorreo: responsable.responsableCorreo || "",
          creadoEn: serverTimestamp(),
        }),
        ...(pacienteUidNotif ? [addDoc(collection(db, "notificaciones"), {
          userId: pacienteUidNotif,
          usuarioId: pacienteUidNotif,
          tipo: "Cita",
          titulo: estado === "Confirmada"
            ? "Cita médica confirmada"
            : estado === "En Revisión"
              ? "Solicitud de cita en revisión"
              : `Actualización de cita: ${estado}`,
          mensaje: mensajePacienteFinal || notaInternaFinal,
          citaId,
          leida: false,
          creadoEn: serverTimestamp(),
        })] : []),
      ]);
      completada(estado === "Confirmada"
        ? reagendando
          ? "Cita reagendada y asignada al especialista."
          : "Cita confirmada y asignada al especialista."
        : `Cita actualizada a ${estado}.`, {
        estado,
        ...(requiereAsignacion && doctor ? {
          doctorId: doctorIdValido,
          doctorNombre: doctor.nombre || doctor.correo,
          especialistaId: doctorIdValido,
          especialistaNombre: doctor.nombre || doctor.correo,
          doctorAsignadoId: doctorIdValido,
          doctorAsignadoNombre: doctor.nombre || doctor.correo,
          doctorAsignado: doctor.nombre || doctor.correo,
          doctorEspecialidad: doctor.especialidad || doctor.cargoArea || "",
          consultorio: consultorioAsignado,
          turnoMedicoId: agendaDestinoId,
          asignadoAUid: doctorIdValido,
          asignadoANombre: doctor.nombre || doctor.correo,
          asignadoACorreo: doctor.correo || "",
          asignadoAArea: doctor.especialidad || doctor.cargoArea || "",
          fechaConfirmada: fecha,
          fechaAsignada: fecha,
          horaConfirmada: hora,
          horaAsignada: hora,
          fechaCita: fecha,
          horaCita: hora,
          agendaMedicaId: agendaDestinoId,
        } : {}),
      });
    } catch (guardarError) {
      setError(guardarError.message || "No se pudo guardar la gestión de la cita.");
    } finally {
      setGuardando(false);
    }
  }

  const historial = historialOrdenado(cita);
  return (
    <VentanaGestion titulo={`Gestionar cita · ${cita.usuarioNombre || cita.nombrePaciente || "Paciente"}`} cerrar={() => {
      if (!guardando) cerrar();
    }} className="admin-case-modal">
      <div className="admin-case-columns">
        <section className="admin-case-expedient">
          <div className="admin-appointment-request">
            <div className="admin-case-heading">
              <h3>Ficha del expediente</h3>
              <span className={`admin-priority is-${normalizarTexto(prioridadDe(cita))}`}>Prioridad {prioridadDe(cita)}</span>
            </div>
            <span className={`admin-state ${claseEstadoAdministrativo(cita.estado)}`}>{cita.estado}</span>
            <CitaStepperAdministrativo cita={cita} />
            <dl className="admin-detail-grid">
              <div><dt>Paciente</dt><dd>{cita.usuarioNombre || cita.nombrePaciente || "—"}</dd></div>
              {(cita.usuarioCorreo || cita.correo) && <div><dt>Correo</dt><dd>{cita.usuarioCorreo || cita.correo}</dd></div>}
              <div><dt>Tipo de consulta</dt><dd>{cita.tipoConsulta || "—"}</dd></div>
              <div><dt>Fecha deseada</dt><dd>{cita.fecha || cita.fechaCita || "—"}</dd></div>
              <div><dt>Disponibilidad</dt><dd>Disponible de {cita.horaDesde || "—"} a {cita.horaHasta || "—"}</dd></div>
            </dl>
            {cita.encargadoCaso?.nombre && (
              <p className="admin-case-contact-line">
                <strong>Encargado en caso:</strong>{" "}
                {[cita.encargadoCaso.nombre, cita.encargadoCaso.parentesco, cita.encargadoCaso.telefono].filter(Boolean).join(" · ")}
              </p>
            )}
            <p><strong>Motivo:</strong> {cita.motivo || cita.descripcion || "—"}</p>
            {evidenciaExistente && (
              <a className="admin-image-link" href={evidenciaExistente} target="_blank" rel="noreferrer">
                <img src={evidenciaExistente} alt="Evidencia de la gestión de la cita" />
                <span>Evidencia registrada</span>
              </a>
            )}
          </div>
          <section className="admin-previous-observations" aria-label="Bitácora cronológica">
            <h4>Bitácora cronológica</h4>
            {historial.length ? (
              <ol>
                {historial.map((movimiento, indice) => {
                  const actor = responsableDe(cita, movimiento, "Centro de Salud Integral");
                  return (
                    <li key={`${milisegundosDe(marcaTiempoDe(movimiento))}-${indice}`}>
                      <strong>{movimiento.estado || "Movimiento"}</strong>
                      <span>
                        {mostrarFecha(marcaTiempoDe(movimiento))} · {actor.nombre}
                        {actor.correo ? ` · ${actor.correo}` : ""}
                        {actor.cargo ? ` · ${actor.cargo}` : ""}
                      </span>
                      {movimiento.observacion && <p>{movimiento.observacion}</p>}
                      {movimiento.observacionPaciente && <p><strong>Mensaje al ciudadano:</strong> {movimiento.observacionPaciente}</p>}
                      {movimiento.evidenciaUrl && <a href={movimiento.evidenciaUrl} target="_blank" rel="noreferrer">Ver evidencia</a>}
                    </li>
                  );
                })}
              </ol>
            ) : <p className="admin-status">No hay movimientos anteriores.</p>}
          </section>
        </section>
        <section className="admin-case-resolution">
          <h3>Resolución institucional</h3>
          <form id="admin-appointment-assignment" className="admin-form admin-clinical-form" onSubmit={guardarAsignacion}>
            <label>Estado del expediente
            <select value={estado} onChange={(event) => {
              if (event.target.value !== estado) {
                setObservacionInterna("");
                setMensajePaciente("");
              }
              setEstado(event.target.value);
            }} required>
                {estadosDisponibles.map((opcion) => <option value={opcion} key={opcion}>{opcion}</option>)}
              </select>
            </label>
            <label>Especialista asignado
              <select
                value={doctorUid}
                onChange={(event) => {
                  const nuevoDoctorUid = event.target.value;
                  setDoctorUid(nuevoDoctorUid);
                  if (nuevoDoctorUid && ["Pendiente", "En Revisión"].includes(estado)) {
                    setEstado("Confirmada");
                  }
                }}
                required={requiereAsignacion}
              >
                <option value="">Seleccionar personal médico activo</option>
                {doctorUid && !doctores.some((persona) => persona.id === doctorUid) && (
                  <option value={doctorUid}>{cita.doctorAsignadoNombre || cita.asignadoANombre || "Especialista asignado"} · No activo</option>
                )}
                {doctoresOrdenados.map((persona) => {
                  const turno = turnosFranja.find((registro) => registro.doctorId === persona.id);
                  return (
                    <option key={persona.id} value={persona.id}>
                      {persona.nombre || persona.correo} · {persona.especialidad || persona.cargoArea || "Especialidad no indicada"} · {turno?.consultorio || "Sin turno programado"}
                    </option>
                  );
                })}
              </select>
            </label>
            {requiereAsignacion && !turnosFranja.some((turno) => doctores.some((persona) => persona.id === turno.doctorId)) && (
              <p className="admin-status">No hay turnos programados para esta franja. Se asignará automáticamente un consultorio que esté libre.</p>
            )}
            <label>Fecha confirmada
              <input type="date" min={fechaHoyCR()} value={fecha} onChange={(event) => setFecha(event.target.value)} required={requiereAsignacion} />
            </label>
            <label>Hora exacta de atención
              <select value={hora} onChange={(event) => setHora(event.target.value)} required={requiereAsignacion}>
                <option value="">Seleccionar hora</option>
                {HORAS_AGENDA.map((franja) => <option value={franja} key={franja}>{franja}</option>)}
              </select>
            </label>
            {cita.estado === "Confirmada" && (
              <>
                <button type="button" className="admin-action-button" onClick={() => {
                  setReagendando(true);
                  setFecha("");
                  setHora("");
                  setError("");
                }}>
                  Reagendar cita
                </button>
                {reagendando && <p className="admin-status">Selecciona la nueva fecha y franja para validar la disponibilidad del especialista.</p>}
              </>
            )}
            <label>Observación técnica interna
              <textarea rows={2} maxLength={300} value={observacionInterna} onChange={(event) => setObservacionInterna(event.target.value)} />
              <span className="admin-character-count">{observacionInterna.length} / 300 caracteres</span>
            </label>
            <label>Mensaje de seguimiento al ciudadano
              <textarea rows={2} maxLength={300} value={mensajePaciente} onChange={(event) => setMensajePaciente(event.target.value)} />
              <span className="admin-character-count">{mensajePaciente.length} / 300 caracteres</span>
            </label>
            <label className="admin-evidence-upload">
              <span className="admin-evidence-upload-title">Adjuntar evidencia institucional</span>
              <input
                key={archivo ? `${archivo.name}-${archivo.size}` : "admin-appointment-evidence-empty"}
                type="file"
                accept="image/*"
                onChange={(event) => setArchivo(event.target.files?.[0] || null)}
              />
            </label>
            {(vistaPrevia || evidenciaExistente) && (
              <div className="admin-evidence-preview">
                <img src={vistaPrevia || evidenciaExistente} alt="Vista previa de evidencia institucional" />
                {archivo && (
                  <button type="button" className="admin-action-button" onClick={() => setArchivo(null)}>
                    Quitar imagen
                  </button>
                )}
              </div>
            )}
          </form>
        </section>
      </div>
      <div className="admin-modal-footer admin-appointment-modal-footer">
        {error && (
          <p className="admin-appointment-save-alert is-error" role="alert">
            {error}
          </p>
        )}
        <div className="admin-modal-footer-actions">
          <button type="button" className="admin-cancel-button" onClick={cerrar} disabled={guardando}>Cancelar</button>
          <button type="submit" form="admin-appointment-assignment" className="btn-primary admin-save-button" disabled={guardando}>
            {guardando ? "Guardando…" : reagendando ? "Guardar reagendamiento" : estado === "Confirmada" ? "Confirmar cita" : "Guardar cambios"}
          </button>
        </div>
      </div>
    </VentanaGestion>
  );
}

function CitaStepperAdministrativo({ cita }) {
  const estado = normalizarTexto(cita.estado);
  const cancelada = ["cancelada", "expirada", "rechazada"].includes(estado);
  const historial = historialOrdenado(cita);
  const paso = estado === "finalizada" || estado === "completada"
    ? 3
    : ["confirmada", "atendida por especialista"].includes(estado)
      || (cancelada && historial.some((movimiento) => normalizarTexto(movimiento.estado) === "confirmada"))
      ? 2
      : 1;
  const nombres = ["Solicitud Pendiente", "Cita Confirmada", "Consulta Finalizada"];
  return (
    <ol
      className={`admin-appointment-stepper${cancelada ? " is-cancelled" : ""}`}
      style={{ "--step-progress": `${((paso - 1) / 2) * 100}%` }}
    >
      {nombres.map((nombre, indice) => {
        const numero = indice + 1;
        return (
          <li className={`${numero < paso ? "is-complete" : ""}${numero === paso && !cancelada ? " is-active" : ""}`} key={nombre}>
            <span>{numero}</span>
            <strong>{nombre}</strong>
          </li>
        );
      })}
    </ol>
  );
}

function FinalizarExpedienteModal({ cita, responsable, cerrar, completada }) {
  const [comentario, setComentario] = useState("");
  const [archivo, setArchivo] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const pacienteUid = cita.usuarioId || cita.userId || "";
  const pacienteNombre = cita.usuarioNombre || cita.nombrePaciente || "Paciente";
  const informeClinico = historialComoArray(cita.historial)
    .find((movimiento) => movimiento.tipoEvento === "informe_clinico");
  const especialista = cita.doctorAsignadoNombre
    || cita.doctorAsignado
    || cita.asignadoANombre
    || cita.especialistaNombre
    || informeClinico?.doctorAsignadoNombre
    || informeClinico?.responsableNombre
    || "Especialista no indicado";
  const fecha = cita.fechaConfirmada || cita.fechaAsignada || cita.fechaCita || cita.fecha || "—";
  const hora = cita.horaConfirmada || cita.horaAsignada || cita.horaCita || "—";
  const diagnostico = cita.diagnosticoClinico
    || cita.evolucionClinica
    || informeClinico?.observacion?.split("\n\n")[0]
    || "El especialista no registró un diagnóstico.";

  function cerrarModal() {
    if (!guardando) cerrar();
  }

  async function finalizar(event) {
    event.preventDefault();
    if (guardando) return;
    if (!db || !cita.id) {
      setError(!db
        ? "Firestore no está disponible. Intenta de nuevo más tarde."
        : "No se pudo identificar la cita para finalizarla.");
      return;
    }
    if (!pacienteUid) {
      setError("No se pudo identificar al ciudadano para enviar la notificación.");
      return;
    }
    const comentarioFinal = comentario.trim();
    if (comentarioFinal.length > 300) {
      setError("El comentario no puede superar los 300 caracteres.");
      return;
    }

    setGuardando(true);
    setError("");
    try {
      const evidenciaUrl = archivo ? await subirImagen(archivo, "nutricion") : "";
      const citaRef = doc(db, "citas_nutricionales", cita.id);
      const auditoriaRef = doc(collection(db, "auditoria"));
      const notificacionRef = doc(collection(db, "notificaciones"));
      const fechaCierre = new Date().toISOString();
      const mensajePaciente = comentarioFinal
        ? `Tu consulta ha sido finalizada y resuelta. ${comentarioFinal}`
        : "Tu consulta ha sido finalizada y resuelta.";
      const resultado = await runTransaction(db, async (transaction) => {
        const citaSnapshot = await transaction.get(citaRef);
        if (!citaSnapshot.exists()) throw new Error("La cita ya no está disponible.");
        const actual = citaSnapshot.data();
        if (!normalizarTexto(actual.estado).startsWith("atendida")) {
          throw new Error("La cita ya no está pendiente de finalización administrativa.");
        }
        const movimiento = {
          estado: "Finalizada",
          observacion: "Expediente finalizado administrativamente.",
          observacionPaciente: comentarioFinal,
          evidenciaUrl,
          fecha: fechaCierre,
          tipoEvento: "cierre_administrativo",
          responsableUid: responsable.responsableUid || "",
          responsableNombre: responsable.responsableNombre || "",
          responsableCorreo: responsable.responsableCorreo || "",
          responsableCargo: responsable.responsableCargo || "",
        };
        const actualizacion = {
          estado: "Finalizada",
          comentarioFinal,
          observacionPaciente: comentarioFinal,
          mensajePaciente: comentarioFinal,
          indicacionesSeguimiento: comentarioFinal,
          finalizadaEn: serverTimestamp(),
          actualizadoEn: serverTimestamp(),
          historial: [...historialComoArray(actual.historial), movimiento],
          ...(evidenciaUrl ? { evidenciaResolucionUrl: evidenciaUrl } : {}),
        };
        transaction.update(citaRef, actualizacion);
        transaction.set(auditoriaRef, {
          modulo: "Citas y Consultas",
          coleccion: "citas_nutricionales",
          documentoId: cita.id,
          accion: "Expediente finalizado administrativamente",
          estado: "Finalizada",
          pacienteUid,
          pacienteNombre,
          detalle: comentarioFinal || "Consulta finalizada y resuelta.",
          evidenciaUrl,
          responsableUid: responsable.responsableUid || "",
          responsableNombre: responsable.responsableNombre || "",
          responsableCorreo: responsable.responsableCorreo || "",
          creadoEn: serverTimestamp(),
        });
        transaction.set(notificacionRef, {
          userId: pacienteUid,
          usuarioId: pacienteUid,
          tipo: "Cita",
          titulo: "Consulta finalizada y resuelta",
          mensaje: mensajePaciente,
          citaId: cita.id,
          leida: false,
          creadoEn: serverTimestamp(),
        });
        return {
          estado: "Finalizada",
          comentarioFinal,
          observacionPaciente: comentarioFinal,
          mensajePaciente: comentarioFinal,
          indicacionesSeguimiento: comentarioFinal,
          evidenciaResolucionUrl: evidenciaUrl,
          finalizadaEn: fechaCierre,
          historial: [...historialComoArray(actual.historial), movimiento],
        };
      });
      completada("El expediente fue finalizado y el ciudadano recibió una notificación.", resultado);
    } catch (guardarError) {
      setError(guardarError.message || "No se pudo finalizar el expediente.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <VentanaGestion
      titulo="Finalizar expediente"
      cerrar={cerrarModal}
      className="admin-finalize-modal"
    >
      <form className="admin-finalize-form" onSubmit={finalizar}>
        <dl className="admin-finalize-summary">
          <div><dt>Paciente</dt><dd>{pacienteNombre}</dd></div>
          <div><dt>Especialista que atendió</dt><dd>{especialista}</dd></div>
          <div><dt>Fecha y hora de consulta</dt><dd>{fecha} · {hora}</dd></div>
        </dl>
        <section className="admin-finalize-diagnosis">
          <h3>Diagnóstico registrado</h3>
          <p>{diagnostico}</p>
        </section>
        <label className="admin-finalize-field">
          Comentario para el paciente
          <textarea
            rows={3}
            maxLength={300}
            value={comentario}
            onChange={(event) => setComentario(event.target.value)}
          />
          <span className="admin-character-count">{comentario.length} / 300 caracteres</span>
        </label>
        <label className="admin-finalize-field">
          Adjuntar evidencia de resolución
          <input
            type="file"
            accept="image/*,.pdf"
            onChange={(event) => setArchivo(event.target.files?.[0] || null)}
          />
          {archivo && <span className="admin-finalize-file-name">{archivo.name}</span>}
        </label>
        {error && <p className="admin-error" role="alert">{error}</p>}
        <footer className="admin-finalize-footer">
          <button type="button" className="admin-cancel-button" onClick={cerrarModal} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="admin-action-button admin-primary-action" disabled={guardando}>
            {guardando ? "Finalizando…" : "Finalizar cita"}
          </button>
        </footer>
      </form>
    </VentanaGestion>
  );
}

function CitasPorAsignarPanel({ citas, doctores, responsable, turnosMedicos = [] }) {
  const [seleccionada, setSeleccionada] = useState(null);
  const [expedientePorFinalizar, setExpedientePorFinalizar] = useState(null);
  const [expedienteLectura, setExpedienteLectura] = useState(null);
  const [actualizacionesLocales, setActualizacionesLocales] = useState({});
  const [pagina, setPagina] = useState(1);
  const [paginaCerradas, setPaginaCerradas] = useState(1);
  const [aviso, setAviso] = useState("");
  const [estadoFiltro, setEstadoFiltro] = useState("activas");
  const [prioridadFiltro, setPrioridadFiltro] = useState("todas");
  const [asignacionFiltro, setAsignacionFiltro] = useState("todos");
  const registrosCitas = useMemo(() => citas.registros.map((cita) => ({
    ...cita,
    ...(actualizacionesLocales[cita.id] || {}),
  })), [citas.registros, actualizacionesLocales]);
  const citasCerradas = registrosCitas.filter((cita) =>
    ["cancelada", "rechazada", "finalizada", "no asistio"].includes(normalizarTexto(cita.estado)));
  const citasVisibles = registrosCitas.filter((cita) =>
    !["cancelada", "rechazada", "finalizada", "no asistio"].includes(normalizarTexto(cita.estado)));
  const pendientesCount = citasVisibles.filter((cita) => normalizarTexto(cita.estado) === "pendiente").length;
  const contarEstado = (estadoContado) => registrosCitas.filter((cita) =>
    normalizarTexto(estadoContado) === "atendida por especialista"
      ? normalizarTexto(cita.estado).startsWith("atendida")
      : normalizarTexto(cita.estado) === normalizarTexto(estadoContado)).length;
  const coincidePrioridad = (cita) => prioridadFiltro === "todas" || prioridadDe(cita) === prioridadFiltro;
  const idsEspecialistaAsignados = (cita) => [
    cita.doctorId,
    cita.doctorAsignadoId,
    cita.especialistaId,
    cita.asignadoAUid,
  ].filter(Boolean);
  const coincideEspecialista = (cita) => asignacionFiltro === "todos"
    || (asignacionFiltro === "sin_asignar"
      ? !idsEspecialistaAsignados(cita).length
      : idsEspecialistaAsignados(cita).includes(asignacionFiltro));
  const citasActivasFiltradas = citasVisibles.filter((cita) =>
    (estadoFiltro === "activas"
      || (normalizarTexto(estadoFiltro) === "atendida por especialista"
        ? normalizarTexto(cita.estado).startsWith("atendida")
        : normalizarTexto(cita.estado) === normalizarTexto(estadoFiltro)))
    && coincidePrioridad(cita)
    && coincideEspecialista(cita),
  ).sort((a, b) => {
    const prioridad = rangoPrioridad(a) - rangoPrioridad(b);
    if (prioridad) return prioridad;
    const fechaHora = (cita) => {
      const fecha = cita.fechaConfirmada || cita.fechaAsignada || cita.fechaCita || cita.fecha || "9999-12-31";
      const hora = cita.horaConfirmada || cita.horaAsignada || cita.horaCita || cita.horaDesde || "23:59";
      return `${fecha}T${hora}`;
    };
    return fechaHora(a).localeCompare(fechaHora(b));
  });
  const citasCerradasFiltradas = estadoFiltro === "cerradas" ? citasCerradas.filter((cita) =>
    coincidePrioridad(cita) && coincideEspecialista(cita)) : [];
  const paginas = Math.max(1, Math.ceil(citasActivasFiltradas.length / ADMIN_CASES_PER_PAGE));
  const paginaVisible = Math.min(pagina, paginas);
  const citasPagina = citasActivasFiltradas.slice(
    (paginaVisible - 1) * ADMIN_CASES_PER_PAGE,
    paginaVisible * ADMIN_CASES_PER_PAGE,
  );
  const paginasCerradas = Math.max(1, Math.ceil(citasCerradasFiltradas.length / ADMIN_CLOSED_CITATIONS_PER_PAGE));
  const paginaCerradasVisible = Math.min(paginaCerradas, paginasCerradas);
  const citasCerradasPagina = citasCerradasFiltradas.slice(
    (paginaCerradasVisible - 1) * ADMIN_CLOSED_CITATIONS_PER_PAGE,
    paginaCerradasVisible * ADMIN_CLOSED_CITATIONS_PER_PAGE,
  );

  useEffect(() => {
    setPagina(1);
    setPaginaCerradas(1);
  }, [citasVisibles.length, estadoFiltro, prioridadFiltro, asignacionFiltro]);

  useEffect(() => {
    if (seleccionada && registrosCitas.some((cita) =>
      cita.id === seleccionada.id
      && ["cancelada", "rechazada", "finalizada"].includes(normalizarTexto(cita.estado)))) {
      setSeleccionada(null);
    }
  }, [seleccionada, registrosCitas]);

  useEffect(() => {
    if (pagina > paginas) setPagina(paginas);
    if (paginaCerradas > paginasCerradas) setPaginaCerradas(paginasCerradas);
  }, [pagina, paginaCerradas, paginas, paginasCerradas]);

  return (
    <section className="admin-card admin-health-panel">
      <div className="admin-section-heading">
        <div>
          <h2>Citas y Consultas</h2>
          <p>Filtra los expedientes por estado, prioridad y especialista asignado.</p>
        </div>
        <strong className="admin-state is-pendientes">{pendientesCount} pendientes</strong>
      </div>
      {aviso && <p className="admin-success" role="status">{aviso}</p>}
      <div className="admin-queue-filterbar">
        <div className="admin-queue-tabs" aria-label="Filtros rápidos de citas">
          <button
            type="button"
            className={`admin-queue-tab${estadoFiltro === "activas" ? " is-active" : ""}`}
            onClick={() => setEstadoFiltro("activas")}
          >
            Activas <b>{citasVisibles.length}</b>
          </button>
          <button
            type="button"
            className={`admin-queue-tab${estadoFiltro === "Pendiente" ? " is-active" : ""}`}
            onClick={() => setEstadoFiltro("Pendiente")}
          >
            Pendientes <b>{pendientesCount}</b>
          </button>
          <button
            type="button"
            className={`admin-queue-tab${normalizarTexto(estadoFiltro) === "en revision" ? " is-active" : ""}`}
            onClick={() => setEstadoFiltro("En Revisión")}
          >
            En Revisión <b>{contarEstado("En Revisión")}</b>
          </button>
          <button
            type="button"
            className={`admin-queue-tab${normalizarTexto(estadoFiltro) === "confirmada" ? " is-active" : ""}`}
            onClick={() => setEstadoFiltro("Confirmada")}
          >
            Confirmadas <b>{contarEstado("Confirmada")}</b>
          </button>
          <button
            type="button"
            className={`admin-queue-tab${normalizarTexto(estadoFiltro) === "atendida por especialista" ? " is-active" : ""}`}
            onClick={() => setEstadoFiltro("Atendida por Especialista")}
          >
            Atendidas <b>{contarEstado("Atendida por Especialista")}</b>
          </button>
          <button
            type="button"
            className={`admin-queue-tab${estadoFiltro === "cerradas" ? " is-active" : ""}`}
            onClick={() => setEstadoFiltro("cerradas")}
          >
            Finalizadas / Cerradas <b>{citasCerradas.length}</b>
          </button>
        </div>
        <div className="admin-appointment-filters">
          <label className="admin-priority-filter">
            <span>Prioridad</span>
            <select value={prioridadFiltro} onChange={(event) => setPrioridadFiltro(event.target.value)}>
              <option value="todas">Todas</option>
              <option value="Alta">Alta</option>
              <option value="Media">Media</option>
              <option value="Normal">Normal</option>
            </select>
          </label>
          <label className="admin-assignment-filter">
            <span>Especialista</span>
            <select value={asignacionFiltro} onChange={(event) => setAsignacionFiltro(event.target.value)}>
              <option value="todos">Todos</option>
              <option value="sin_asignar">Sin asignar</option>
              {doctores.map((doctor) => <option value={doctor.id} key={doctor.id}>{doctor.nombre} · {doctor.cargoArea}</option>)}
            </select>
          </label>
        </div>
      </div>
      {estadoFiltro !== "cerradas" && (
        <>
          {citas.cargando ? <MensajeColeccion datos={citas} vacio="" />
            : citas.error ? <MensajeColeccion datos={citas} vacio="" />
              : citasPagina.length ? (
                <div className="admin-pending-appointments admin-queue-appointments">
                  {citasPagina.map((cita) => (
                    <article className="admin-appointment-card admin-queue-appointment-card" key={cita.id}>
                      <div className="admin-queue-patient">
                        <strong>{cita.usuarioNombre || cita.nombrePaciente || "Paciente"}</strong>
                        <span>{cita.tipoConsulta || "Consulta de salud"}</span>
                        <span className="admin-queue-motive">{cita.motivo || cita.descripcion || "Sin motivo indicado."}</span>
                      </div>
                      <div className="admin-queue-schedule">
                        <strong>Horario</strong>
                        {(cita.fechaConfirmada || cita.fechaAsignada)
                          && (cita.horaConfirmada || cita.horaAsignada || cita.horaCita) ? (
                          <span>Confirmada: {cita.fechaConfirmada || cita.fechaAsignada} · {cita.horaConfirmada || cita.horaAsignada || cita.horaCita}</span>
                        ) : (
                          <span>Solicitada: {cita.fecha || cita.fechaCita || "Fecha sin indicar"} · {cita.horaDesde || "—"} a {cita.horaHasta || "—"}</span>
                        )}
                      </div>
                      <div className="admin-queue-specialist">
                        <strong>Especialista asignado</strong>
                        {cita.doctorNombre || cita.especialistaNombre || cita.doctorAsignadoNombre || cita.doctorAsignado || cita.asignadoANombre ? (
                          <span className="admin-queue-appointment-doctor">{cita.doctorNombre || cita.especialistaNombre || cita.doctorAsignadoNombre || cita.doctorAsignado || cita.asignadoANombre}</span>
                        ) : (
                          <span className="admin-queue-appointment-unassigned">Pendiente de asignar</span>
                        )}
                      </div>
                      <div className="admin-queue-actions">
                        <div className="admin-appointment-badges">
                          <span className={`admin-priority is-${normalizarTexto(prioridadDe(cita))}`}>Prioridad {prioridadDe(cita)}</span>
                          <span className={`admin-state ${claseEstadoAdministrativo(estadoDe(cita, "cita"))}`}>{cita.estado}</span>
                        </div>
                        {normalizarTexto(cita.estado).startsWith("atendida") ? (
                          <button
                            type="button"
                            className="admin-action-button admin-primary-action"
                            onClick={() => setExpedientePorFinalizar(cita)}
                          >
                            Finalizar expediente
                          </button>
                        ) : (
                          <button type="button" className="admin-action-button admin-primary-action" onClick={() => setSeleccionada(cita)}>
                            Gestionar Expediente
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              ) : <p className="admin-status admin-empty-state">No hay citas que coincidan con los filtros.</p>}
          <AdminPaginacion
            pagina={paginaVisible}
            paginas={paginas}
            total={citasActivasFiltradas.length}
            porPagina={ADMIN_CASES_PER_PAGE}
            onChange={setPagina}
            etiqueta="Paginación de citas y consultas"
          />
        </>
      )}
      {estadoFiltro === "cerradas" && citas.cargando && <MensajeColeccion datos={citas} vacio="" />}
      {estadoFiltro === "cerradas" && citas.error && <MensajeColeccion datos={citas} vacio="" />}
      {!citas.cargando && !citas.error && estadoFiltro === "cerradas" && (
        <section className="admin-health-section admin-queue-closed-section">
          <h3>Citas Terminadas / Finalizadas</h3>
          {citasCerradasPagina.length ? (
            <div className="admin-pending-appointments admin-queue-appointments">
              {citasCerradasPagina.map((cita) => (
                <article className="admin-appointment-card admin-queue-appointment-card admin-queue-closed-card" key={cita.id}>
                  <div className="admin-queue-patient">
                    <strong>{cita.usuarioNombre || cita.nombrePaciente || "Paciente"}</strong>
                    <span>{cita.tipoConsulta || cita.area || "Consulta de salud"}</span>
                  </div>
                  <div className="admin-queue-schedule">
                    <strong>Fecha y hora</strong>
                    <span>{cita.fechaConfirmada || cita.fechaAsignada || cita.fechaCita || cita.fecha || "Fecha sin indicar"} · {cita.horaConfirmada || cita.horaAsignada || cita.horaCita || "—"}</span>
                  </div>
                  <div className="admin-queue-specialist">
                    <strong>Especialista asignado</strong>
                    <span className={cita.doctorNombre || cita.especialistaNombre || cita.doctorAsignadoNombre || cita.doctorAsignado || cita.asignadoANombre ? "admin-queue-appointment-doctor" : "admin-queue-appointment-unassigned"}>
                      {cita.doctorNombre || cita.especialistaNombre || cita.doctorAsignadoNombre || cita.doctorAsignado || cita.asignadoANombre || "Pendiente de asignar"}
                    </span>
                  </div>
                  <div className="admin-queue-actions">
                    <div className="admin-appointment-badges">
                      <span className={`admin-state ${claseEstadoAdministrativo(estadoDe(cita, "cita"))}`}>{cita.estado}</span>
                      <span className={`admin-priority is-${normalizarTexto(prioridadDe(cita))}`}>Prioridad {prioridadDe(cita)}</span>
                    </div>
                    <button type="button" className="admin-action-button" onClick={() => setExpedienteLectura(cita)}>
                      Ver Expediente
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : <p className="admin-status admin-empty-state">No hay citas cerradas que coincidan con los filtros.</p>}
          <AdminPaginacion
            pagina={paginaCerradasVisible}
            paginas={paginasCerradas}
            total={citasCerradasFiltradas.length}
            porPagina={ADMIN_CLOSED_CITATIONS_PER_PAGE}
            onChange={setPaginaCerradas}
            etiqueta="Paginación de citas cerradas"
          />
        </section>
      )}
      {seleccionada && (
        <GestionAsignacionCita
          cita={seleccionada}
          doctores={doctores}
          turnosMedicos={turnosMedicos}
          responsable={responsable}
          cerrar={() => setSeleccionada(null)}
          completada={(texto, datosActualizados) => {
            const citaGestionadaId = [seleccionada.id, seleccionada.citaId]
              .find((identificador) => typeof identificador === "string" && identificador.trim());
            if (datosActualizados && citaGestionadaId) {
              setActualizacionesLocales((previo) => ({
                ...previo,
                [citaGestionadaId]: {
                  ...previo[citaGestionadaId],
                  ...datosActualizados,
                },
              }));
            }
            setSeleccionada(null);
            setAviso(texto);
          }}
        />
      )}
      {expedientePorFinalizar && (
        <FinalizarExpedienteModal
          cita={expedientePorFinalizar}
          responsable={responsable}
          cerrar={() => setExpedientePorFinalizar(null)}
          completada={(texto, datosActualizados) => {
            const citaId = expedientePorFinalizar.id;
            setActualizacionesLocales((previo) => ({
              ...previo,
              [citaId]: {
                ...previo[citaId],
                ...datosActualizados,
              },
            }));
            setExpedientePorFinalizar(null);
            setAviso(texto);
          }}
        />
      )}
      {expedienteLectura && (
        <ExpedienteCitaLectura cita={expedienteLectura} cerrar={() => setExpedienteLectura(null)} />
      )}
    </section>
  );
}

function ExpedienteCitaLectura({ cita, cerrar }) {
  const especialista = cita.doctorAsignadoNombre || cita.doctorAsignado || cita.asignadoANombre || "Pendiente de asignar";
  const historial = historialOrdenado(cita);
  return (
    <VentanaGestion titulo={`Expediente · ${cita.usuarioNombre || cita.nombrePaciente || "Paciente"}`} cerrar={cerrar} estado={cita.estado}>
      <div className="admin-readonly-appointment-content">
        <section className="admin-appointment-request">
          <div className="admin-case-heading">
            <h3>Resumen de la cita</h3>
            <span className={`admin-priority is-${normalizarTexto(prioridadDe(cita))}`}>Prioridad {prioridadDe(cita)}</span>
          </div>
          <CitaStepperAdministrativo cita={cita} />
          <dl className="admin-detail-grid">
            <div><dt>Paciente</dt><dd>{cita.usuarioNombre || cita.nombrePaciente || "—"}</dd></div>
            {(cita.usuarioCorreo || cita.correo) && <div><dt>Correo</dt><dd>{cita.usuarioCorreo || cita.correo}</dd></div>}
            <div><dt>Tipo de consulta</dt><dd>{cita.tipoConsulta || cita.area || "—"}</dd></div>
            <div><dt>Fecha y hora</dt><dd>{cita.fechaConfirmada || cita.fechaAsignada || cita.fechaCita || cita.fecha || "—"} · {cita.horaConfirmada || cita.horaAsignada || cita.horaCita || "—"}</dd></div>
            <div><dt>Especialista</dt><dd>{especialista}</dd></div>
          </dl>
          <p><strong>Motivo:</strong> {cita.motivo || cita.descripcion || "Sin motivo indicado."}</p>
        </section>
        <section className="admin-previous-observations" aria-label="Bitácora cronológica">
          <h3>Bitácora cronológica</h3>
          {historial.length ? (
            <ol>
              {historial.map((movimiento, indice) => {
                const actor = responsableDe(cita, movimiento, "Centro de Salud Integral");
                return (
                  <li key={`${milisegundosDe(marcaTiempoDe(movimiento))}-${indice}`}>
                    <strong>{movimiento.estado || "Movimiento"}</strong>
                    <span>
                      {mostrarFecha(marcaTiempoDe(movimiento))} · {actor.nombre}
                      {actor.correo ? ` · ${actor.correo}` : ""}
                      {actor.cargo ? ` · ${actor.cargo}` : ""}
                    </span>
                    {movimiento.observacion && <p>{movimiento.observacion}</p>}
                    {movimiento.observacionPaciente && <p><strong>Mensaje al ciudadano:</strong> {movimiento.observacionPaciente}</p>}
                    {movimiento.evidenciaUrl && <a href={movimiento.evidenciaUrl} target="_blank" rel="noreferrer">Ver evidencia</a>}
                  </li>
                );
              })}
            </ol>
          ) : <p className="admin-status">No hay movimientos registrados.</p>}
        </section>
      </div>
      <div className="admin-modal-footer">
        <button type="button" className="admin-action-button" onClick={cerrar}>Cerrar expediente</button>
      </div>
    </VentanaGestion>
  );
}

const MEDICAMENTO_CLINICO_VACIO = {
  destinatario: "titular",
  modoNombre: "catalogo",
  nombre: "",
  dosis: "",
  unidad: "tabletas",
  cantidadPorToma: "",
  frecuencia: "",
  duracion: "",
  cantidad: "",
  vencimiento: "",
  indicaciones: "",
};

function GestionConsultaClinica({
  cita, uid, correoUsuario, responsable, catalogoMedicamentos = [], cerrar, completada,
}) {
  const [dependientes, setDependientes] = useState([]);
  const [responsableTitular, setResponsableTitular] = useState({
    nombre: cita.usuarioNombre || cita.nombrePaciente || "Titular",
    correo: cita.usuarioCorreo || cita.correo || "",
  });
  const [alergiasTitular, setAlergiasTitular] = useState("");
  const [cargandoDatosClinicos, setCargandoDatosClinicos] = useState(true);
  const [errorDatosClinicos, setErrorDatosClinicos] = useState("");
  const [peso, setPeso] = useState("");
  const [estaturaCm, setEstaturaCm] = useState("");
  const [medicamentos, setMedicamentos] = useState([{ ...MEDICAMENTO_CLINICO_VACIO }]);
  const [medicamentoActivoIndice, setMedicamentoActivoIndice] = useState(0);
  const [paginaMedicamentos, setPaginaMedicamentos] = useState(1);
  const [paginaMedicamentosActuales, setPaginaMedicamentosActuales] = useState(1);
  const [tabAtencion, setTabAtencion] = useState("signos");
  const [vinculosFamiliares, setVinculosFamiliares] = useState([]);
  const [encargadoCasoActivo, setEncargadoCasoActivo] = useState(cita.encargadoCaso || null);
  const [tipoVinculoNuevo, setTipoVinculoNuevo] = useState("Encargado / Hijo");
  const [nombreVinculoNuevo, setNombreVinculoNuevo] = useState("");
  const [cedulaVinculoNuevo, setCedulaVinculoNuevo] = useState("");
  const [parentescoVinculoNuevo, setParentescoVinculoNuevo] = useState("");
  const [telefonoVinculoNuevo, setTelefonoVinculoNuevo] = useState("");
  const [guardandoVinculo, setGuardandoVinculo] = useState(false);
  const [avisoVinculo, setAvisoVinculo] = useState("");
  const [errorVinculo, setErrorVinculo] = useState("");
  const [diagnostico, setDiagnostico] = useState("");
  const [archivoEvidencia, setArchivoEvidencia] = useState(null);
  const [vistaPreviaEvidencia, setVistaPreviaEvidencia] = useState("");
  const [medicamentosPaciente, setMedicamentosPaciente] = useState([]);
  const [valoresRenovacion, setValoresRenovacion] = useState({});
  const [medicamentoEnRenovacion, setMedicamentoEnRenovacion] = useState("");
  const [reactivaciones, setReactivaciones] = useState([]);
  const [guardandoMedicamentoId, setGuardandoMedicamentoId] = useState("");
  const [avisoMedicamentos, setAvisoMedicamentos] = useState(null);
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const pacienteUid = cita.usuarioId || cita.userId || "";
  const medicamentosPorPagina = 4;
  const paginasMedicamentos = Math.max(1, Math.ceil(medicamentosPaciente.length / medicamentosPorPagina));
  const paginaMedicamentosVisible = Math.min(paginaMedicamentos, paginasMedicamentos);
  const medicamentosPacientePagina = medicamentosPaciente.slice(
    (paginaMedicamentosVisible - 1) * medicamentosPorPagina,
    paginaMedicamentosVisible * medicamentosPorPagina,
  );
  const paginasMedicamentosActuales = Math.max(1, Math.ceil(medicamentos.length / medicamentosPorPagina));
  const paginaMedicamentosActualesVisible = Math.min(paginaMedicamentosActuales, paginasMedicamentosActuales);
  const medicamentosConsultaPagina = medicamentos
    .map((medicamento, indice) => ({ medicamento, indice }))
    .slice(
      (paginaMedicamentosActualesVisible - 1) * medicamentosPorPagina,
      paginaMedicamentosActualesVisible * medicamentosPorPagina,
    );
  const indiceMedicamentoActivo = Math.min(medicamentoActivoIndice, Math.max(0, medicamentos.length - 1));
  const medicamentoActivo = medicamentos[indiceMedicamentoActivo] || { ...MEDICAMENTO_CLINICO_VACIO };
  const imcCalculado = calcularIMC(peso, estaturaCm);
  const resumenAlergias = cargandoDatosClinicos
    ? "Cargando alergias registradas."
    : errorDatosClinicos
      ? "No se pudieron cargar las alergias registradas."
      : [
        `${cita.usuarioNombre || "Paciente"}: ${alergiasTitular}`,
        ...dependientes.map((persona) =>
          `${persona.nombreCompleto}: ${persona.alergiasNotas || "Sin alergias registradas."}`),
      ].join(" · ");
  const medicamentosAnteriores = [...new Set(catalogoMedicamentos
    .map((medicamento) => String(medicamento.nombre || medicamento.nombreMedicamento || "").trim())
    .filter(Boolean))]
    .filter((nombre) => !MEDICAMENTOS_CCSS_REFERENCIA.some((referencia) =>
      normalizarTexto(referencia) === normalizarTexto(nombre)))
    .sort((a, b) => a.localeCompare(b, "es"));

  useEffect(() => {
    if (!archivoEvidencia) {
      setVistaPreviaEvidencia("");
      return undefined;
    }
    const url = URL.createObjectURL(archivoEvidencia);
    setVistaPreviaEvidencia(url);
    return () => URL.revokeObjectURL(url);
  }, [archivoEvidencia]);

  useEffect(() => {
    let activa = true;
    async function cargarDatosClinicos() {
      setCargandoDatosClinicos(true);
      setErrorDatosClinicos("");
      try {
        const [fichas, personas, cuentaTitular, antropometria, porUsuarioId, porUserId, porCuidador, porPropietario] = await Promise.all([
          getDocs(query(collection(db, "fichas_emergencia"), where("userId", "==", pacienteUid))),
          getDocs(query(collection(db, "dependientes_botiquin"), where("cuidadorUid", "==", pacienteUid))),
          getDoc(doc(db, "usuarios", pacienteUid)),
          obtenerUltimaAntropometria(pacienteUid),
          getDocs(query(collection(db, "medicamentos_usuario"), where("usuarioId", "==", pacienteUid))),
          getDocs(query(collection(db, "medicamentos_usuario"), where("userId", "==", pacienteUid))),
          getDocs(query(collection(db, "medicamentos_usuario"), where("cuidadorUid", "==", pacienteUid))),
          getDocs(query(collection(db, "medicamentos_usuario"), where("propietarioId", "==", pacienteUid))),
        ]);
        if (!activa) return;
        const fichaPorId = fichas.empty
          ? await getDoc(doc(db, "fichas_emergencia", pacienteUid))
          : null;
        if (!activa) return;
        const ficha = fichas.docs[0]?.data() || (fichaPorId?.exists() ? fichaPorId.data() : null);
        setAlergiasTitular(ficha?.alergias || "Sin alergias registradas.");
        setDependientes(personas.docs.map((documento) => ({ id: documento.id, ...documento.data() })));
        const medicamentosCargados = [...new Map([
          ...porUsuarioId.docs,
          ...porUserId.docs,
          ...porCuidador.docs,
          ...porPropietario.docs,
        ].map((documento) => [documento.id, { id: documento.id, ...documento.data() }])).values()]
          .filter((medicamento) => [
            medicamento.usuarioId,
            medicamento.userId,
            medicamento.cuidadorUid,
            medicamento.propietarioId,
          ].includes(pacienteUid))
          .sort((a, b) => String(a.nombre || a.nombreMedicamento || "").localeCompare(String(b.nombre || b.nombreMedicamento || ""), "es"));
        setMedicamentosPaciente(medicamentosCargados);
        setValoresRenovacion(medicamentosCargados.reduce((valores, medicamento) => ({
          ...valores,
          [medicamento.id]: {
            cantidadDisponible: String(medicamento.cantidadDisponible ?? ""),
            fechaVencimiento: medicamento.fechaVencimiento || "",
          },
        }), {}));
        const perfilTitular = cuentaTitular.exists() ? cuentaTitular.data() : {};
        setResponsableTitular({
          nombre: perfilTitular.nombre || cita.usuarioNombre || cita.nombrePaciente || "Titular",
          correo: perfilTitular.correo || cita.usuarioCorreo || cita.correo || "",
        });
        setVinculosFamiliares(Array.isArray(perfilTitular.vinculosFamiliares)
          ? perfilTitular.vinculosFamiliares.filter((vinculo) => vinculo && typeof vinculo === "object")
          : []);
        setPeso(antropometria.peso);
        setEstaturaCm(antropometria.estatura);
      } catch (cargaError) {
        console.error("Error al cargar antecedentes de la consulta:", cargaError);
        if (activa) setErrorDatosClinicos("No se pudieron cargar todos los antecedentes del paciente. La consulta no puede cerrarse hasta verificarlos.");
      } finally {
        if (activa) setCargandoDatosClinicos(false);
      }
    }
    if (pacienteUid) cargarDatosClinicos();
    else {
      setCargandoDatosClinicos(false);
      setErrorDatosClinicos("La cita no identifica al paciente.");
    }
    return () => { activa = false; };
  }, [pacienteUid]);

  function actualizarMedicamento(indice, campo, valor) {
    setError("");
    setMedicamentos((actuales) => actuales.map((medicamento, posicion) =>
      posicion === indice ? { ...medicamento, [campo]: valor } : medicamento,
    ));
  }

  function seleccionarMedicamento(indice, valor) {
    setError("");
    setMedicamentos((actuales) => actuales.map((medicamento, posicion) =>
      posicion === indice
        ? {
          ...medicamento,
          modoNombre: valor === "__manual__" ? "manual" : "catalogo",
          nombre: valor === "__manual__" ? "" : valor,
        }
        : medicamento,
    ));
  }

  async function reactivarMedicamento(medicamento) {
    if (guardandoMedicamentoId) return;
    const valores = valoresRenovacion[medicamento.id] || {};
    const cantidadDisponible = Number(valores.cantidadDisponible);
    const fechaVencimiento = String(valores.fechaVencimiento || "");
    if (!Number.isFinite(cantidadDisponible) || cantidadDisponible <= 0
      || !/^\d{4}-\d{2}-\d{2}$/.test(fechaVencimiento)
      || fechaVencimiento < fechaHoyCR()) {
      setAvisoMedicamentos({ error: true, texto: "Indica una cantidad mayor a cero y una fecha de vencimiento válida." });
      return;
    }
    setGuardandoMedicamentoId(medicamento.id);
    setAvisoMedicamentos(null);
    try {
      const referencia = doc(db, "medicamentos_usuario", medicamento.id);
      const snapshot = await getDoc(referencia);
      if (!snapshot.exists()) throw new Error("El medicamento ya no está disponible.");
      const actual = snapshot.data();
      if (![actual.usuarioId, actual.userId, actual.cuidadorUid, actual.propietarioId].includes(pacienteUid)) {
        throw new Error("El medicamento no pertenece al expediente de este paciente.");
      }
      await updateDoc(referencia, {
        cantidadDisponible,
        fechaVencimiento,
        estado: "Activo",
        actualizadoEn: serverTimestamp(),
      });
      const medicamentoActualizado = {
        ...medicamento,
        cantidadDisponible,
        fechaVencimiento,
        estado: "Activo",
      };
      setMedicamentosPaciente((actuales) => actuales.map((item) =>
        item.id === medicamento.id ? medicamentoActualizado : item));
      const resumen = {
        medicamentoId: medicamento.id,
        nombre: medicamento.nombre || medicamento.nombreMedicamento || "Medicamento",
        cantidadDisponible,
        unidadDispensacion: medicamento.unidadDispensacion || "unidades",
        fechaVencimiento,
      };
      setReactivaciones((actuales) => [
        ...actuales.filter((item) => item.medicamentoId !== medicamento.id),
        resumen,
      ]);
      setMedicamentoEnRenovacion("");
      setAvisoMedicamentos({ texto: `${resumen.nombre} fue reactivado y se agregó al resumen de la consulta.` });
    } catch (errorReactivacion) {
      setAvisoMedicamentos({ error: true, texto: errorReactivacion.message || "No se pudo reactivar el medicamento." });
    } finally {
      setGuardandoMedicamentoId("");
    }
  }

  async function guardarVinculoEnExpediente() {
    if (guardandoVinculo) return;
    const vinculo = {
      tipoVinculo: tipoVinculoNuevo,
      nombre: nombreVinculoNuevo.trim(),
      cedula: cedulaVinculoNuevo.trim(),
      parentesco: parentescoVinculoNuevo.trim(),
      telefono: telefonoVinculoNuevo.trim(),
    };
    if (!db || !pacienteUid || !cita.id) {
      setErrorVinculo("No se pudo identificar al paciente o la cita.");
      return;
    }
    if (!vinculo.nombre || !vinculo.cedula || !vinculo.parentesco || !vinculo.telefono) {
      setErrorVinculo("Completa nombre, cédula, parentesco y teléfono.");
      return;
    }
    const encargadoCaso = {
      nombre: vinculo.nombre,
      parentesco: vinculo.parentesco,
      telefono: vinculo.telefono,
      tipoVinculo: vinculo.tipoVinculo,
    };
    const usuarioRef = doc(db, "usuarios", pacienteUid);
    const citaRef = doc(db, "citas_nutricionales", cita.id);
    setGuardandoVinculo(true);
    setAvisoVinculo("");
    setErrorVinculo("");
    try {
      const vinculosActualizados = await runTransaction(db, async (transaction) => {
        const usuarioSnapshot = await transaction.get(usuarioRef);
        const citaSnapshot = await transaction.get(citaRef);
        if (!usuarioSnapshot.exists() || !citaSnapshot.exists()) {
          throw new Error("El perfil del paciente o la cita ya no están disponibles.");
        }
        const citaActual = citaSnapshot.data();
        if ((citaActual.usuarioId || citaActual.userId) !== pacienteUid) {
          throw new Error("La cita no corresponde al paciente seleccionado.");
        }
        const existentes = Array.isArray(usuarioSnapshot.data().vinculosFamiliares)
          ? usuarioSnapshot.data().vinculosFamiliares
          : [];
        const siguientes = [
          ...existentes.filter((actual) => String(actual?.cedula || "").trim() !== vinculo.cedula),
          vinculo,
        ];
        transaction.update(usuarioRef, {
          vinculosFamiliares: siguientes,
          actualizadoEn: serverTimestamp(),
        });
        transaction.update(citaRef, {
          encargadoCaso,
          actualizadoEn: serverTimestamp(),
        });
        return siguientes;
      });
      setVinculosFamiliares(vinculosActualizados);
      setEncargadoCasoActivo(encargadoCaso);
      setAvisoVinculo("El vínculo se guardó en el perfil y en esta cita.");
      setNombreVinculoNuevo("");
      setCedulaVinculoNuevo("");
      setParentescoVinculoNuevo("");
      setTelefonoVinculoNuevo("");
    } catch (errorGuardar) {
      setErrorVinculo(errorGuardar.message || "No se pudo guardar el vínculo en el expediente.");
    } finally {
      setGuardandoVinculo(false);
    }
  }

  async function vincularExistenteEnCaso(vinculo) {
    if (guardandoVinculo || !db || !pacienteUid || !cita.id) return;
    const encargadoCaso = {
      nombre: String(vinculo.nombre || "").trim(),
      parentesco: String(vinculo.parentesco || "").trim(),
      telefono: String(vinculo.telefono || "").trim(),
      tipoVinculo: vinculo.tipoVinculo === "Adulto Mayor" ? "Adulto Mayor" : "Encargado / Hijo",
    };
    if (!encargadoCaso.nombre || !encargadoCaso.parentesco || !encargadoCaso.telefono) {
      setErrorVinculo("El vínculo guardado no contiene nombre, parentesco y teléfono.");
      return;
    }
    const citaRef = doc(db, "citas_nutricionales", cita.id);
    setGuardandoVinculo(true);
    setAvisoVinculo("");
    setErrorVinculo("");
    try {
      await runTransaction(db, async (transaction) => {
        const citaSnapshot = await transaction.get(citaRef);
        if (!citaSnapshot.exists()) throw new Error("La cita ya no está disponible.");
        const citaActual = citaSnapshot.data();
        if ((citaActual.usuarioId || citaActual.userId) !== pacienteUid) {
          throw new Error("La cita no corresponde al paciente seleccionado.");
        }
        transaction.update(citaRef, { encargadoCaso, actualizadoEn: serverTimestamp() });
      });
      setEncargadoCasoActivo(encargadoCaso);
      setAvisoVinculo("El vínculo se asoció a esta cita.");
    } catch (errorVincular) {
      setErrorVinculo(errorVincular.message || "No se pudo asociar el vínculo a esta cita.");
    } finally {
      setGuardandoVinculo(false);
    }
  }

  async function quitarVinculoDelPaciente(vinculo) {
    if (guardandoVinculo || !db || !pacienteUid || !cita.id) return;
    const usuarioRef = doc(db, "usuarios", pacienteUid);
    const citaRef = doc(db, "citas_nutricionales", cita.id);
    setGuardandoVinculo(true);
    setAvisoVinculo("");
    setErrorVinculo("");
    try {
      const vinculosActualizados = await runTransaction(db, async (transaction) => {
        const usuarioSnapshot = await transaction.get(usuarioRef);
        const citaSnapshot = await transaction.get(citaRef);
        if (!usuarioSnapshot.exists() || !citaSnapshot.exists()) {
          throw new Error("El perfil del paciente o la cita ya no están disponibles.");
        }
        const existentes = Array.isArray(usuarioSnapshot.data().vinculosFamiliares)
          ? usuarioSnapshot.data().vinculosFamiliares
          : [];
        const siguientes = existentes.filter((actual) =>
          String(actual?.cedula || "").trim() !== String(vinculo.cedula || "").trim());
        transaction.update(usuarioRef, {
          vinculosFamiliares: siguientes,
          actualizadoEn: serverTimestamp(),
        });
        const encargadoActual = citaSnapshot.data().encargadoCaso;
        const correspondeCaso = encargadoActual
          && encargadoActual.nombre === vinculo.nombre
          && encargadoActual.parentesco === vinculo.parentesco
          && encargadoActual.telefono === vinculo.telefono;
        if (correspondeCaso) {
          transaction.update(citaRef, {
            encargadoCaso: deleteField(),
            actualizadoEn: serverTimestamp(),
          });
        }
        return { vinculos: siguientes, quitarCaso: Boolean(correspondeCaso) };
      });
      setVinculosFamiliares(vinculosActualizados.vinculos);
      if (vinculosActualizados.quitarCaso) setEncargadoCasoActivo(null);
      setAvisoVinculo("El vínculo se quitó del perfil del paciente.");
    } catch (errorQuitar) {
      setErrorVinculo(errorQuitar.message || "No se pudo quitar el vínculo del perfil.");
    } finally {
      setGuardandoVinculo(false);
    }
  }

  async function finalizarConsulta(event) {
    event.preventDefault();
    if (guardando || errorDatosClinicos || cargandoDatosClinicos) return;
    if (!diagnostico.trim() || diagnostico.length > 300) {
      setError("Registra el diagnóstico o las indicaciones finales en un máximo de 300 caracteres.");
      setTabAtencion("signos");
      return;
    }
    if (!peso.trim() || !estaturaCm.trim()) {
      setError("Completa el peso y la estatura antes de enviar el informe.");
      setTabAtencion("signos");
      return;
    }
    const prescripciones = medicamentos.filter((medicamento) => medicamento.nombre.trim());
    if (prescripciones.some((medicamento) =>
      !medicamento.dosis.trim()
      || !medicamento.cantidadPorToma
      || !medicamento.frecuencia.trim()
      || !medicamento.duracion.trim()
      || !medicamento.cantidad
      || !medicamento.vencimiento
      || !medicamento.indicaciones.trim())) {
      setError("Completa todos los datos de cada medicamento nuevo agregado.");
      setTabAtencion("medicamentos");
      return;
    }
    setGuardando(true);
    setError("");
    try {
      const pesoRegistro = peso;
      const estaturaRegistro = estaturaCm;
      const doctorId = cita.doctorAsignadoId || uid;
      const doctorNombre = cita.doctorAsignadoNombre || responsable.responsableNombre;
      const evidenciaUrl = archivoEvidencia ? await subirImagen(archivoEvidencia, "nutricion") : "";
      await registrarAntropometria({
        userId: pacienteUid,
        peso: pesoRegistro,
        estaturaCm: estaturaRegistro,
        registradoPor: responsable.responsableNombre,
        registradoPorUid: uid,
        doctorAsignadoId: doctorId,
        doctorAsignadoNombre: doctorNombre,
        citaId: cita.id,
      });

      const idsMedicamentos = [];
      for (const medicamento of prescripciones) {
        const propietario = medicamento.destinatario === "titular"
          ? {
            propietarioId: pacienteUid,
            propietarioNombre: cita.usuarioNombre || cita.nombrePaciente || "Paciente",
            tipoPropietario: "personal",
            cuidadorNombre: "",
            cuidadorCorreo: "",
          }
          : dependientes.find((persona) => persona.id === medicamento.destinatario)
            ? {
              propietarioId: medicamento.destinatario,
              propietarioNombre: dependientes.find((persona) => persona.id === medicamento.destinatario).nombreCompleto,
              tipoPropietario: "adulto_mayor",
              cuidadorNombre: responsableTitular.nombre,
              cuidadorCorreo: responsableTitular.correo,
            }
            : null;
        if (!propietario) throw new Error("Selecciona un destinatario válido para cada prescripción.");
        const medicamentoId = await prescribirMedicamento({
          pacienteUid,
          propietarioId: propietario.propietarioId,
          propietarioNombre: propietario.propietarioNombre,
          tipoPropietario: propietario.tipoPropietario,
          cuidadorUid: pacienteUid,
          cuidadorNombre: propietario.cuidadorNombre,
          cuidadorCorreo: propietario.cuidadorCorreo,
          citaId: cita.id,
          nombreMedicamento: medicamento.nombre,
          dosis: medicamento.dosis,
          unidadDispensacion: medicamento.unidad,
          cantidadPorToma: medicamento.cantidadPorToma,
          frecuencia: medicamento.frecuencia,
          duracion: medicamento.duracion,
          cantidadAsignada: medicamento.cantidad,
          fechaVencimiento: medicamento.vencimiento,
          renovacionesPermitidas: 0,
          indicaciones: medicamento.indicaciones,
          prescritoPor: doctorNombre,
          prescritoPorUid: uid,
          enteResponsable: "Centro de Salud Integral",
        });
        idsMedicamentos.push(medicamentoId);
      }

      const citaRef = doc(db, "citas_nutricionales", cita.id);
      const agendaRef = agendaActivaParaCita(cita);
      await runTransaction(db, async (transaction) => {
        const citaSnapshot = await transaction.get(citaRef);
        if (!citaSnapshot.exists()) throw new Error("La cita ya no está disponible.");
        const actual = citaSnapshot.data();
        if (actual.estado !== "Confirmada" || !coincideAsignadoCuenta(actual, uid, correoUsuario)) {
          throw new Error("La cita dejó de estar activa o ya no está asignada a tu cuenta.");
        }
        const agendaSnapshot = agendaRef ? await transaction.get(agendaRef) : null;
        const movimiento = {
          estado: "Atendida por Especialista",
          observacion: [
            diagnostico.trim(),
            reactivaciones.length
              ? `Medicamentos reactivados: ${reactivaciones.map((item) => `${item.nombre} (${item.cantidadDisponible} ${item.unidadDispensacion}, vence ${item.fechaVencimiento})`).join("; ")}.`
              : "",
          ].filter(Boolean).join("\n\n"),
          evidenciaUrl,
          tipoEvento: "informe_clinico",
          fecha: new Date().toISOString(),
          responsableUid: uid,
          responsableNombre: responsable.responsableNombre,
          responsableCorreo: responsable.responsableCorreo,
          responsableCargo: responsable.responsableCargo,
          doctorAsignadoId: doctorId,
          doctorAsignadoNombre: doctorNombre,
        };
        transaction.update(citaRef, {
          estado: "Atendida por Especialista",
          diagnosticoClinico: diagnostico.trim(),
          evolucionClinica: diagnostico.trim(),
          medicamentosReactivados: reactivaciones,
          evidenciaClinicaUrl: evidenciaUrl,
          atendidaEn: serverTimestamp(),
          antropometriaRegistrada: true,
          medicamentosPrescritosIds: idsMedicamentos,
          actualizadoEn: serverTimestamp(),
          historial: [...historialComoArray(actual.historial), movimiento],
        });
        if (agendaRef && agendaSnapshot?.exists()) {
          transaction.update(agendaRef, camposAgendaDisponible());
        }
      });
      completada("Informe enviado a Administración. La cita queda pendiente de validación del Director.");
    } catch (guardarError) {
      setError(guardarError.message || "No se pudo finalizar la consulta.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <VentanaGestion titulo={`Atención clínica · ${cita.usuarioNombre || cita.nombrePaciente || "Paciente"}`} cerrar={() => {
      if (!guardando) cerrar();
    }} className="admin-clinical-modal">
      <form className="admin-form admin-clinical-form admin-clinical-workflow" onSubmit={finalizarConsulta}>
      <header className="admin-clinical-summary">
        <div className="admin-clinical-summary-patient">
          <strong>{cita.usuarioNombre || cita.nombrePaciente || "Paciente"}</strong>
          <span>{cita.tipoConsulta || "Consulta general"}</span>
          <span>
            {cita.fechaConfirmada || cita.fechaCita || cita.fechaDeseada || cita.fechaAsignada || cita.fecha || "—"}
            {" · "}
            {cita.horaConfirmada || cita.horaExacta || cita.horaDeseada || cita.horaAsignada || cita.horaCita || "—"}
          </span>
          {encargadoCasoActivo?.nombre && (
            <span className="admin-clinical-case-contact">
              Encargado: {[encargadoCasoActivo.nombre, encargadoCasoActivo.parentesco].filter(Boolean).join(" · ")}
            </span>
          )}
        </div>
        <span className={`admin-priority is-${normalizarTexto(prioridadDe(cita))}`}>Prioridad {prioridadDe(cita)}</span>
        <div className="admin-clinical-allergy-summary" title={resumenAlergias}>
          <strong>Alergias registradas</strong>
          <span>{resumenAlergias}</span>
        </div>
      </header>
      <nav className="admin-clinical-tabs" role="tablist" aria-label="Secciones de atención clínica">
        <button
          type="button"
          role="tab"
          id="admin-clinical-tab-signos"
          aria-selected={tabAtencion === "signos"}
          aria-controls="admin-clinical-panel-signos"
          className={tabAtencion === "signos" ? "is-active" : ""}
          onClick={() => setTabAtencion("signos")}
        >
          Signos y Diagnóstico
        </button>
        <button
          type="button"
          role="tab"
          id="admin-clinical-tab-medicamentos"
          aria-selected={tabAtencion === "medicamentos"}
          aria-controls="admin-clinical-panel-medicamentos"
          className={tabAtencion === "medicamentos" ? "is-active" : ""}
          onClick={() => setTabAtencion("medicamentos")}
        >
          Receta y Medicamentos
        </button>
        <button
          type="button"
          role="tab"
          id="admin-clinical-tab-vinculo"
          aria-selected={tabAtencion === "vinculo"}
          aria-controls="admin-clinical-panel-vinculo"
          className={tabAtencion === "vinculo" ? "is-active" : ""}
          onClick={() => setTabAtencion("vinculo")}
        >
          Encargado / Adulto Mayor
        </button>
      </nav>
        {tabAtencion !== "vinculo" && (
        <section className="admin-clinical-section admin-clinical-patient-column">
        {tabAtencion === "signos" && (
          <div className="admin-clinical-signs-panel" id="admin-clinical-panel-signos" role="tabpanel" aria-labelledby="admin-clinical-tab-signos">
            <section className="admin-clinical-complaint">
              <h3>Motivo de consulta</h3>
              <p>{cita.motivo || cita.descripcion || "Sin motivo de consulta registrado."}</p>
            </section>
            <div className="admin-clinical-measurements">
            <label>Peso (kg)
              <input name="peso" type="text" inputMode="decimal" value={peso} onChange={(event) => setPeso(event.target.value)} required />
            </label>
            <label>Estatura (cm o m)
              <input name="estaturaCm" type="text" inputMode="decimal" value={estaturaCm} onChange={(event) => setEstaturaCm(event.target.value)} required />
            </label>
            <label>IMC calculado
              <output className="admin-clinical-imc" aria-live="polite">
                {imcCalculado ? `${imcCalculado.imc} · ${imcCalculado.categoria}` : "Se calcula al ingresar los datos"}
              </output>
            </label>
              </div>
            </div>
          )}
          {tabAtencion === "medicamentos" && (
          <section className="admin-clinical-medication-history" aria-label="Medicamentos ya prescritos">
            <div className="admin-section-heading">
              <div>
                <h3>Medicamentos ya prescritos</h3>
                <p>Tratamientos personales y de adultos mayores vinculados al titular.</p>
              </div>
            </div>
            {avisoMedicamentos && (
              <p className={avisoMedicamentos.error ? "admin-error" : "admin-success"} role={avisoMedicamentos.error ? "alert" : "status"}>
                {avisoMedicamentos.texto}
              </p>
            )}
            {medicamentosPaciente.length === 0 ? (
              <p className="admin-clinical-empty">No hay medicamentos prescritos registrados.</p>
            ) : (
            <>
            <div className="admin-clinical-medication-list">
              {medicamentosPacientePagina.map((medicamento) => {
                const valores = valoresRenovacion[medicamento.id] || {};
                const nombreMedicamento = medicamento.nombre || medicamento.nombreMedicamento || "Medicamento";
                const adultoMayor = medicamento.tipoPropietario === "adulto_mayor";
                const dependiente = dependientes.find((persona) => persona.id === medicamento.propietarioId);
                const mostrarRenovacion = medicamentoEnRenovacion === medicamento.id;
                return (
                  <article className="admin-clinical-medication-entry" key={medicamento.id}>
                    <div className="admin-clinical-medication-details">
                      <strong>{nombreMedicamento}</strong>
                      <span>{medicamento.dosis || "Dosis sin indicar"} · {medicamento.frecuencia || "Frecuencia sin indicar"}</span>
                      <span>Disponible: {medicamento.cantidadDisponible ?? 0} {medicamento.unidadDispensacion || "unidades"}</span>
                      <span>Vencimiento: {medicamento.fechaVencimiento || "Sin fecha registrada"} · Estado: {medicamento.estado || "Activo"}</span>
                      {adultoMayor && (
                        <span>
                          Adulto mayor: {medicamento.propietarioNombre || dependiente?.nombreCompleto || "No identificado"}
                          {" · Cuidador responsable: "}
                          {medicamento.cuidadorNombre || responsableTitular.nombre}
                          {medicamento.cuidadorCorreo || responsableTitular.correo
                            ? ` · ${medicamento.cuidadorCorreo || responsableTitular.correo}`
                            : ""}
                        </span>
                      )}
                    </div>
                    <div className="admin-clinical-reactivate-action">
                      <button
                        type="button"
                        className="admin-action-button admin-clinical-reactivate-button"
                        aria-expanded={mostrarRenovacion}
                        aria-controls={`renovar-${medicamento.id}`}
                        disabled={Boolean(guardandoMedicamentoId) || cargandoDatosClinicos}
                        onClick={() => setMedicamentoEnRenovacion(mostrarRenovacion ? "" : medicamento.id)}
                      >
                        {mostrarRenovacion ? "Cerrar" : "Reactivar"}
                      </button>
                    </div>
                    {mostrarRenovacion && (
                      <div className="admin-clinical-medication-renewal" id={`renovar-${medicamento.id}`}>
                        <label>Cantidad renovada ({medicamento.unidadDispensacion || "unidades"})
                          <input
                            type="number"
                            min="0.001"
                            step="0.001"
                            value={valores.cantidadDisponible ?? ""}
                            onChange={(event) => setValoresRenovacion((actuales) => ({
                              ...actuales,
                              [medicamento.id]: {
                                ...actuales[medicamento.id],
                                cantidadDisponible: event.target.value,
                              },
                            }))}
                          />
                        </label>
                        <label>Nueva fecha de vencimiento
                          <input
                            type="date"
                            min={fechaHoyCR()}
                            value={valores.fechaVencimiento || ""}
                            onChange={(event) => setValoresRenovacion((actuales) => ({
                              ...actuales,
                              [medicamento.id]: {
                                ...actuales[medicamento.id],
                                fechaVencimiento: event.target.value,
                              },
                            }))}
                          />
                        </label>
                        <div className="admin-clinical-renewal-actions">
                          <button
                            type="button"
                            className="admin-action-button"
                            disabled={guardandoMedicamentoId === medicamento.id || Boolean(guardandoMedicamentoId) || cargandoDatosClinicos}
                            onClick={() => reactivarMedicamento(medicamento)}
                          >
                            {guardandoMedicamentoId === medicamento.id ? "Guardando…" : "Guardar renovación"}
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
            <AdminPaginacion pagina={paginaMedicamentosVisible} paginas={paginasMedicamentos} cambiar={setPaginaMedicamentos} total={medicamentosPaciente.length} porPagina={medicamentosPorPagina} etiqueta="Medicamentos prescritos" />
            </>
            )}
            {reactivaciones.length > 0 && (
              <div className="admin-clinical-reactivated-summary">
                <strong>Medicamentos reactivados en esta consulta</strong>
                {reactivaciones.map((item) => (
                  <span key={item.medicamentoId}>
                    {item.nombre} · {item.cantidadDisponible} {item.unidadDispensacion} · Vence {item.fechaVencimiento}
                  </span>
                ))}
              </div>
            )}
          </section>
          )}
        </section>
        )}

        {tabAtencion === "vinculo" && (
          <div className="admin-clinical-family-grid" id="admin-clinical-panel-vinculo" role="tabpanel" aria-labelledby="admin-clinical-tab-vinculo">
            <section className="admin-clinical-section admin-clinical-family-form-panel">
              <div className="admin-section-heading">
                <div>
                  <h3>Registrar / Vincular al caso</h3>
                  <p>Guarda el vínculo en el perfil y asócialo a la consulta actual.</p>
                </div>
              </div>
              <div className="admin-clinical-family-fields">
                <label>Tipo de vínculo
                  <select value={tipoVinculoNuevo} onChange={(event) => setTipoVinculoNuevo(event.target.value)} disabled={guardandoVinculo}>
                    <option value="Encargado / Hijo">Encargado / Hijo</option>
                    <option value="Adulto Mayor">Adulto Mayor</option>
                  </select>
                </label>
                <label>Nombre completo
                  <input value={nombreVinculoNuevo} maxLength={120} onChange={(event) => setNombreVinculoNuevo(event.target.value)} disabled={guardandoVinculo} />
                </label>
                <label>Cédula
                  <input value={cedulaVinculoNuevo} maxLength={30} onChange={(event) => setCedulaVinculoNuevo(event.target.value)} disabled={guardandoVinculo} />
                </label>
                <label>Parentesco
                  <input value={parentescoVinculoNuevo} maxLength={60} onChange={(event) => setParentescoVinculoNuevo(event.target.value)} disabled={guardandoVinculo} />
                </label>
                <label>Teléfono
                  <input type="tel" value={telefonoVinculoNuevo} maxLength={30} onChange={(event) => setTelefonoVinculoNuevo(event.target.value)} disabled={guardandoVinculo} />
                </label>
              </div>
              {errorVinculo && <p className="admin-error" role="alert">{errorVinculo}</p>}
              {avisoVinculo && <p className="admin-success" role="status">{avisoVinculo}</p>}
              <button type="button" className="admin-action-button" onClick={guardarVinculoEnExpediente} disabled={guardandoVinculo}>
                {guardandoVinculo ? "Guardando vínculo…" : "Guardar vínculo en expediente"}
              </button>
            </section>
            <section className="admin-clinical-section admin-clinical-family-list-panel">
              <div className="admin-section-heading">
                <div>
                  <h3>Vínculos registrados del paciente</h3>
                  <p>Selecciona uno para vincularlo a esta consulta o quítalo del perfil.</p>
                </div>
              </div>
              {vinculosFamiliares.length === 0 ? (
                <p className="admin-clinical-empty">No hay vínculos registrados en el perfil.</p>
              ) : (
                <ul className="admin-clinical-family-list">
                  {vinculosFamiliares.map((vinculo, indice) => (
                    <li key={`${vinculo.cedula || vinculo.nombre}-${indice}`}>
                      <div className="admin-clinical-family-details">
                        <strong>{vinculo.nombre || "Sin nombre"} · {vinculo.tipoVinculo || "Encargado / Hijo"}</strong>
                        <span>{[vinculo.cedula, vinculo.parentesco, vinculo.telefono].filter(Boolean).join(" · ")}</span>
                      </div>
                      <div className="admin-clinical-family-actions">
                        <button type="button" className="admin-action-button" onClick={() => vincularExistenteEnCaso(vinculo)} disabled={guardandoVinculo}>
                          Vincular a esta consulta
                        </button>
                        <button type="button" className="admin-cancel-button" onClick={() => quitarVinculoDelPaciente(vinculo)} disabled={guardandoVinculo}>
                          Quitar
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {tabAtencion === "medicamentos" && (
        <section className="admin-clinical-section admin-clinical-medication-column" id="admin-clinical-panel-medicamentos" role="tabpanel" aria-labelledby="admin-clinical-tab-medicamentos">
          <div className="admin-section-heading">
            <div>
              <h3>Medicamentos de la consulta</h3>
              <p>Prescribe solo si la consulta requiere un tratamiento adicional. Confirma existencias con Farmacia.</p>
            </div>
          </div>
          <div className="admin-clinical-current-medication-list" aria-label="Medicamentos agregados en esta consulta">
            {medicamentosConsultaPagina.map(({ medicamento, indice }) => (
              <article className={`admin-clinical-current-medication${indiceMedicamentoActivo === indice ? " is-active" : ""}`} key={`medicamento-actual-${indice}`}>
                <div>
                  <strong>{medicamento.nombre || `Medicamento ${indice + 1}`}</strong>
                  <span>{medicamento.dosis || "Dosis pendiente"} · {medicamento.frecuencia || "Frecuencia pendiente"}</span>
                </div>
                <div className="admin-clinical-current-medication-actions">
                  <button type="button" className="admin-action-button" onClick={() => setMedicamentoActivoIndice(indice)}>Editar</button>
                  {medicamentos.length > 1 && (
                    <button
                      type="button"
                      className="admin-action-button"
                      onClick={() => {
                        setMedicamentos((actuales) => actuales.filter((_, posicion) => posicion !== indice));
                        setMedicamentoActivoIndice((actual) => actual > indice ? actual - 1 : Math.min(actual, medicamentos.length - 2));
                      }}
                    >
                      Quitar
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
          <AdminPaginacion
            pagina={paginaMedicamentosActualesVisible}
            paginas={paginasMedicamentosActuales}
            cambiar={setPaginaMedicamentosActuales}
            total={medicamentos.length}
            porPagina={medicamentosPorPagina}
            etiqueta="Medicamentos de esta consulta"
          />
          <fieldset className="admin-clinical-prescription">
              <legend>Agregar medicamento nuevo (opcional)</legend>
              <div className="admin-clinical-prescription-fields">
              <label>Destinatario
                <select value={medicamentoActivo.destinatario} onChange={(event) => actualizarMedicamento(indiceMedicamentoActivo, "destinatario", event.target.value)}>
                  <option value="titular">Paciente titular</option>
                  {dependientes.map((persona) => (
                    <option value={persona.id} key={persona.id}>{persona.nombreCompleto} · Adulto mayor</option>
                  ))}
                </select>
              </label>
              <label>Medicamento
                <select
                  value={medicamentoActivo.modoNombre === "manual" ? "__manual__" : medicamentoActivo.nombre}
                  onChange={(event) => seleccionarMedicamento(indiceMedicamentoActivo, event.target.value)}
                >
                  <option value="">Selecciona un medicamento</option>
                  <optgroup label="Catálogo de referencia CCSS">
                    {MEDICAMENTOS_CCSS_REFERENCIA.map((nombre) => <option value={nombre} key={nombre}>{nombre}</option>)}
                  </optgroup>
                  {medicamentosAnteriores.length > 0 && (
                    <optgroup label="Recetas institucionales previas">
                      {medicamentosAnteriores.map((nombre) => <option value={nombre} key={nombre}>{nombre}</option>)}
                    </optgroup>
                  )}
                  <option value="__manual__">Otro medicamento (escribir)</option>
                </select>
                {medicamentoActivo.modoNombre === "manual" && (
                  <input
                    value={medicamentoActivo.nombre}
                    maxLength={120}
                    placeholder="Escribe el nombre del medicamento"
                    onChange={(event) => actualizarMedicamento(indiceMedicamentoActivo, "nombre", event.target.value)}
                  />
                )}
              </label>
              <label>Dosis
                <input value={medicamentoActivo.dosis} maxLength={100} onChange={(event) => actualizarMedicamento(indiceMedicamentoActivo, "dosis", event.target.value)} />
              </label>
              <label>Unidad
                <select value={medicamentoActivo.unidad} onChange={(event) => actualizarMedicamento(indiceMedicamentoActivo, "unidad", event.target.value)}>
                  {UNIDADES_DISPENSACION.map((unidad) => <option key={unidad} value={unidad}>{unidad}</option>)}
                </select>
              </label>
              <label>Cantidad por toma
                <input type="number" min="0.001" step="0.001" value={medicamentoActivo.cantidadPorToma} onChange={(event) => actualizarMedicamento(indiceMedicamentoActivo, "cantidadPorToma", event.target.value)} />
              </label>
              <label>Frecuencia
                <input maxLength={100} value={medicamentoActivo.frecuencia} onChange={(event) => actualizarMedicamento(indiceMedicamentoActivo, "frecuencia", event.target.value)} />
              </label>
              <label>Duración
                <input maxLength={100} value={medicamentoActivo.duracion} onChange={(event) => actualizarMedicamento(indiceMedicamentoActivo, "duracion", event.target.value)} />
              </label>
              <label>Cantidad disponible
                <input type="number" min="0.001" step="0.001" value={medicamentoActivo.cantidad} onChange={(event) => actualizarMedicamento(indiceMedicamentoActivo, "cantidad", event.target.value)} />
              </label>
              <label>Fecha de vencimiento
                <input type="date" min={fechaHoyCR()} value={medicamentoActivo.vencimiento} onChange={(event) => actualizarMedicamento(indiceMedicamentoActivo, "vencimiento", event.target.value)} />
              </label>
              <label>Indicaciones
                <textarea rows={2} maxLength={300} value={medicamentoActivo.indicaciones} onChange={(event) => actualizarMedicamento(indiceMedicamentoActivo, "indicaciones", event.target.value)} />
              </label>
              </div>
          </fieldset>
          <button type="button" className="admin-action-button admin-clinical-add-medication" onClick={() => {
            const nuevoIndice = medicamentos.length;
            setMedicamentos((actuales) => [...actuales, { ...MEDICAMENTO_CLINICO_VACIO }]);
            setMedicamentoActivoIndice(nuevoIndice);
            setPaginaMedicamentosActuales(Math.floor(nuevoIndice / medicamentosPorPagina) + 1);
          }}>
            Agregar medicamento
          </button>
        </section>
        )}

        {tabAtencion === "signos" && (
        <section className="admin-clinical-section admin-clinical-report-column">
          <div className="admin-section-heading">
            <div>
              <h3>Diagnóstico / Evolución clínica</h3>
              <p>El informe quedará en el expediente para la validación final del Director.</p>
            </div>
          </div>
          <label>Diagnóstico / Evolución clínica
            <textarea rows={2} maxLength={300} value={diagnostico} onChange={(event) => setDiagnostico(event.target.value)} required />
            <span className={`admin-character-count${diagnostico.length > 270 ? " is-warning" : ""}`}>
              {diagnostico.length} / 300 caracteres
            </span>
          </label>
          <label className="admin-evidence-upload">
            <span className="admin-evidence-upload-title">Adjuntar evidencia clínica, receta o imagen</span>
            <input
              key={archivoEvidencia ? `${archivoEvidencia.name}-${archivoEvidencia.size}` : "admin-clinical-evidence-empty"}
              type="file"
              accept="image/*"
              onChange={(event) => setArchivoEvidencia(event.target.files?.[0] || null)}
            />
          </label>
          {vistaPreviaEvidencia && (
            <div className="admin-evidence-preview">
              <img src={vistaPreviaEvidencia} alt="Vista previa de evidencia clínica" />
              <button type="button" className="admin-action-button" onClick={() => setArchivoEvidencia(null)}>
                Quitar imagen
              </button>
            </div>
          )}
        </section>
        )}
        {error && <p className="admin-error" role="alert">{error}</p>}
        <footer className="admin-clinical-footer">
          <button type="button" className="admin-cancel-button" onClick={cerrar} disabled={guardando}>Cancelar</button>
          <button type="submit" className="admin-action-button admin-primary-action" disabled={guardando || cargandoDatosClinicos || Boolean(errorDatosClinicos)}>
            {guardando ? "Enviando informe…" : "Enviar informe al Administrador"}
          </button>
        </footer>
      </form>
    </VentanaGestion>
  );
}

function ConsultasMedicasPanel({ citas, uid, correoUsuario, responsable, catalogoMedicamentos }) {
  const [consultaActiva, setConsultaActiva] = useState(null);
  const [expedienteLectura, setExpedienteLectura] = useState(null);
  const [paginaActivas, setPaginaActivas] = useState(1);
  const [paginaFinalizadas, setPaginaFinalizadas] = useState(1);
  const [aviso, setAviso] = useState("");
  const [errorAccion, setErrorAccion] = useState("");
  const [guardandoNoAsistenciaId, setGuardandoNoAsistenciaId] = useState("");
  const [actualizacionesLocales, setActualizacionesLocales] = useState({});
  const registrosCitas = (Array.isArray(citas.registros) ? citas.registros : []).map((cita) => ({
    ...cita,
    ...(actualizacionesLocales[cita.id] || {}),
  }));
  const activas = registrosCitas
    .filter((cita) => cita.estado === "Confirmada" && coincideAsignadoCuenta(cita, uid, correoUsuario))
    .sort((a, b) => `${a.fechaConfirmada || a.fechaCita || a.fechaDeseada || a.fechaAsignada || ""}T${a.horaConfirmada || a.horaExacta || a.horaDeseada || a.horaAsignada || ""}`.localeCompare(
      `${b.fechaConfirmada || b.fechaCita || b.fechaDeseada || b.fechaAsignada || ""}T${b.horaConfirmada || b.horaExacta || b.horaDeseada || b.horaAsignada || ""}`,
    ));
  const finalizadas = registrosCitas
    .filter((cita) =>
      ["finalizada", "rechazada", "cancelada", "no asistio"].includes(normalizarTexto(cita.estado))
      && coincideAsignadoCuenta(cita, uid, correoUsuario))
    .sort((a, b) => String(b.finalizadaEn || b.fechaAsignada || "").localeCompare(String(a.finalizadaEn || a.fechaAsignada || "")));
  const paginasActivas = Math.max(1, Math.ceil(activas.length / ADMIN_CASES_PER_PAGE));
  const paginasFinalizadas = Math.max(1, Math.ceil(finalizadas.length / ADMIN_CASES_PER_PAGE));
  const paginaActivaVisible = Math.min(paginaActivas, paginasActivas);
  const paginaFinalizadaVisible = Math.min(paginaFinalizadas, paginasFinalizadas);
  const activasPagina = activas.slice(
    (paginaActivaVisible - 1) * ADMIN_CASES_PER_PAGE,
    paginaActivaVisible * ADMIN_CASES_PER_PAGE,
  );
  const finalizadasPagina = finalizadas.slice(
    (paginaFinalizadaVisible - 1) * ADMIN_CASES_PER_PAGE,
    paginaFinalizadaVisible * ADMIN_CASES_PER_PAGE,
  );

  useEffect(() => {
    if (paginaActivas > paginasActivas) setPaginaActivas(paginasActivas);
    if (paginaFinalizadas > paginasFinalizadas) setPaginaFinalizadas(paginasFinalizadas);
  }, [paginaActivas, paginaFinalizadas, paginasActivas, paginasFinalizadas]);

  async function marcarNoAsistio(cita) {
    const citaId = typeof cita?.id === "string" && cita.id.trim() ? cita.id : "";
    if (!db || !citaId) {
      setErrorAccion(!db
        ? "Firestore no está disponible. Intenta de nuevo más tarde."
        : "No se pudo identificar la cita para actualizar su estado.");
      return;
    }
    if (guardandoNoAsistenciaId) return;
    setGuardandoNoAsistenciaId(citaId);
    setErrorAccion("");
    setAviso("");
    try {
      const citaRef = doc(db, "citas_nutricionales", citaId);
      const turnoLiberado = await runTransaction(db, async (transaction) => {
        const citaSnapshot = await transaction.get(citaRef);
        if (!citaSnapshot.exists()) throw new Error("La cita ya no está disponible.");
        const actual = { id: citaId, ...citaSnapshot.data() };
        if (actual.estado !== "Confirmada" || !coincideAsignadoCuenta(actual, uid, correoUsuario)) {
          throw new Error("La cita dejó de estar activa o ya no está asignada a tu cuenta.");
        }
        const agendaRef = agendaActivaParaCita(actual);
        const agendaSnapshot = agendaRef ? await transaction.get(agendaRef) : null;
        if (agendaSnapshot?.exists() && agendaSnapshot.data().citaId
          && agendaSnapshot.data().citaId !== citaId) {
          throw new Error("El turno médico está asociado a otra cita y no se puede liberar.");
        }
        const movimiento = {
          estado: "No asistió",
          observacion: "El paciente no se presentó a la cita confirmada.",
          fecha: new Date().toISOString(),
          tipoEvento: "inasistencia_medica",
          responsableUid: uid,
          responsableNombre: responsable.responsableNombre,
          responsableCorreo: responsable.responsableCorreo,
          responsableCargo: responsable.responsableCargo,
        };
        transaction.update(citaRef, {
          estado: "No asistió",
          actualizadoEn: serverTimestamp(),
          historial: [...historialComoArray(actual.historial), movimiento],
        });
        if (agendaRef && agendaSnapshot?.exists()) {
          transaction.update(agendaRef, camposAgendaDisponible());
        }
        return Boolean(agendaRef && agendaSnapshot?.exists());
      });
      setActualizacionesLocales((actuales) => ({
        ...actuales,
        [citaId]: { ...(actuales[citaId] || {}), estado: "No asistió" },
      }));
      setAviso(turnoLiberado
        ? "La cita se marcó como No asistió y el consultorio quedó disponible."
        : "La cita se marcó como No asistió; no se encontró un turno de agenda asociado para liberar.");
    } catch (error) {
      setErrorAccion(error.message || "No se pudo registrar la inasistencia.");
    } finally {
      setGuardandoNoAsistenciaId("");
    }
  }

  return (
    <section className="admin-card admin-health-panel admin-doctor-consultations">
      <div className="admin-section-heading">
        <div>
          <h2>Mis Consultas</h2>
          <p>Solo se muestran las citas asignadas a tu cuenta institucional.</p>
        </div>
      </div>
      {aviso && <p className="admin-success" role="status">{aviso}</p>}
      {errorAccion && <p className="admin-error" role="alert">{errorAccion}</p>}
      {citas.cargando && <MensajeColeccion datos={citas} vacio="" />}
      {citas.error && <MensajeColeccion datos={citas} vacio="" />}
      {!citas.cargando && !citas.error && (
        <>
          <section className="admin-health-section">
            <h3>Confirmadas / Activas</h3>
            {activas.length ? (
              <div className="admin-clinical-appointments">
                {activasPagina.map((cita) => (
                  <article className="admin-appointment-card admin-doctor-appointment-row" key={cita.id}>
                    <div className="admin-doctor-patient">
                      <strong>{cita.usuarioNombre || cita.nombrePaciente || "Paciente"}</strong>
                      <span>{cita.tipoConsulta || "Consulta"}</span>
                      <span className="admin-doctor-motive">{cita.motivo || cita.descripcion || "Sin motivo"}</span>
                    </div>
                    <div className="admin-doctor-schedule">
                      <strong>Fecha y hora</strong>
                      <span>
                        {cita.fechaConfirmada || cita.fechaCita || cita.fechaDeseada || cita.fechaAsignada || cita.fecha || "—"}
                        {" · "}
                        {cita.horaConfirmada || cita.horaExacta || cita.horaDeseada || cita.horaAsignada || cita.horaCita || "—"}
                      </span>
                    </div>
                    <div className="admin-doctor-history-actions">
                      <button
                        type="button"
                        className="admin-action-button admin-primary-action"
                        onClick={() => setConsultaActiva(cita)}
                      >
                        Atender consulta
                      </button>
                      <button
                        type="button"
                        className="admin-action-button"
                        onClick={() => marcarNoAsistio(cita)}
                      >
                        {guardandoNoAsistenciaId === cita.id ? "Actualizando…" : "No llegó a la cita"}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            ) : <p className="admin-status admin-empty-state">No tienes consultas confirmadas asignadas.</p>}
            <AdminPaginacion pagina={paginaActivaVisible} paginas={paginasActivas} total={activas.length} porPagina={ADMIN_CASES_PER_PAGE} onChange={setPaginaActivas} etiqueta="Paginación de consultas activas" />
          </section>
          <section className="admin-health-section">
            <h3>Historial de Citas (Finalizadas y Cerradas)</h3>
            {finalizadas.length ? finalizadasPagina.map((cita) => (
              <article className="admin-appointment-card admin-doctor-appointment-row is-readonly" key={cita.id}>
                <div className="admin-doctor-patient">
                  <strong>{cita.usuarioNombre || cita.nombrePaciente || "Paciente"}</strong>
                  <span>{cita.tipoConsulta || cita.area || "Consulta"}</span>
                  <span className="admin-doctor-motive">{cita.motivo || cita.descripcion || "Sin motivo"}</span>
                </div>
                <div className="admin-doctor-schedule">
                  <strong>Fecha y hora</strong>
                  <span>
                    {cita.fechaConfirmada || cita.fechaCita || cita.fechaDeseada || cita.fechaAsignada || cita.fecha || "—"}
                    {" · "}
                    {cita.horaConfirmada || cita.horaExacta || cita.horaDeseada || cita.horaAsignada || cita.horaCita || "—"}
                  </span>
                </div>
                <div className="admin-doctor-history-actions">
                  <span className={`admin-state ${claseEstadoAdministrativo(estadoDe(cita, "cita"))}`}>
                    {normalizarTexto(cita.estado) === "finalizada" ? "Finalizada" : cita.estado}
                  </span>
                  <button type="button" className="admin-action-button" onClick={() => setExpedienteLectura(cita)}>
                    Ver expediente
                  </button>
                </div>
              </article>
            )) : <p className="admin-status admin-empty-state">Aún no tienes citas finalizadas o cerradas.</p>}
            <AdminPaginacion pagina={paginaFinalizadaVisible} paginas={paginasFinalizadas} total={finalizadas.length} porPagina={ADMIN_CASES_PER_PAGE} onChange={setPaginaFinalizadas} etiqueta="Paginación del historial de citas" />
          </section>
        </>
      )}
      {consultaActiva && (
        <GestionConsultaClinica
          cita={consultaActiva}
          uid={uid}
          correoUsuario={correoUsuario}
          responsable={responsable}
          catalogoMedicamentos={catalogoMedicamentos}
          cerrar={() => setConsultaActiva(null)}
          completada={(texto) => {
            setConsultaActiva(null);
            setAviso(texto);
          }}
        />
      )}
      {expedienteLectura && (
        <ExpedienteCitaLectura cita={expedienteLectura} cerrar={() => setExpedienteLectura(null)} />
      )}
    </section>
  );
}

export function AdminPanelPage() {
  const {
    user, userData, rol, esAdmin, esDirectorEnte, esColaboradorEnte, esFarmaceutico, esMedico, nombreEnte,
  } = useAuth();
  const usuario = user;
  const perfilUsuario = userData;
  const correoUsuario = normalizarTexto(perfilUsuario?.correo || usuario?.email);
  const config = CONFIGURACION_ENTES[rol];
  const area = config?.area || "";
  const especialistas = useColeccion(
    "cuerpo_medico",
    rol === "admin_salud" && esDirectorEnte,
  );
  const turnosMedicosFirestore = useColeccion(
    "agenda_medica",
    rol === "admin_salud" && esDirectorEnte,
  );
  const [turnosMedicosLocales, setTurnosMedicosLocales] = useState([]);
  useEffect(() => {
    setTurnosMedicosLocales(registrosDe(turnosMedicosFirestore));
  }, [turnosMedicosFirestore.registros]);
  const turnosMedicos = {
    ...turnosMedicosFirestore,
    registros: turnosMedicosLocales,
  };
  const guardarTurnoMedicoLocal = (turno) => {
    setTurnosMedicosLocales((actuales) => [
      ...(Array.isArray(actuales) ? actuales : []).filter((registro) => registro.id !== turno.id),
      turno,
    ]);
  };
  const eliminarTurnoMedicoLocal = (turnoId) => {
    setTurnosMedicosLocales((actuales) =>
      (Array.isArray(actuales) ? actuales : []).filter((registro) => registro.id !== turnoId),
    );
  };
  const horariosSalud = useColeccion("horarios_salud", rol === "admin_salud" && esDirectorEnte);
  const tramitesMunicipalesDirector = useColeccion(
    "tramites_comunidad",
    rol === "admin_municipal" && esDirectorEnte,
  );
  const filtrosAsignacionColaborador = [
    { campo: "asignadoAUid", valor: user?.uid || "" },
    ...(correoUsuario ? [{ campo: "asignadoACorreo", valor: correoUsuario }] : []),
  ].filter((filtro) => filtro.valor);
  const tramitesMunicipalesColaborador = useColeccionConFiltros(
    "tramites_comunidad",
    rol === "admin_municipal" && esColaboradorEnte,
    filtrosAsignacionColaborador,
  );
  const tramitesFuente = esDirectorEnte ? tramitesMunicipalesDirector : tramitesMunicipalesColaborador;
  const tramites = {
    ...tramitesFuente,
    registros: registrosDe(tramitesFuente).filter((registro) => registro && typeof registro === "object").filter((registro) =>
      rol === "admin_municipal"
      && esTramiteMunicipal(registro)
      && (!esColaboradorEnte || coincideAsignadoCuenta(registro, user?.uid || "", correoUsuario))),
  };
  const reportesMunicipalesDirector = useColeccion(
    "reportes_infraestructura",
    rol === "admin_municipal" && esDirectorEnte,
  );
  const reportesMunicipalesColaborador = useColeccionConFiltros(
    "reportes_infraestructura",
    rol === "admin_municipal" && esColaboradorEnte,
    filtrosAsignacionColaborador,
  );
  const reportes = esDirectorEnte ? reportesMunicipalesDirector : reportesMunicipalesColaborador;
  const citasDirector = useColeccion(
    "citas_nutricionales",
    rol === "admin_salud" && esDirectorEnte,
  );
  const filtrosCitasMedico = [
    { campo: "asignadoAUid", valor: user?.uid || "" },
    ...(correoUsuario ? [{ campo: "asignadoACorreo", valor: correoUsuario }] : []),
  ].filter((filtro) => filtro.valor);
  const citasMedico = useColeccionConFiltros(
    "citas_nutricionales",
    rol === "admin_salud" && esMedico,
    filtrosCitasMedico,
  );
  const citasFuente = esDirectorEnte ? citasDirector : citasMedico;
  const citas = {
    ...citasFuente,
    registros: [...registrosDe(citasFuente)]
      .filter((cita) => cita && typeof cita === "object")
      .filter((cita) => {
        if (esDirectorEnte) return true;
        if (!esMedico) return false;
        return ["Confirmada", "Finalizada"].includes(cita.estado)
          && coincideAsignadoCuenta(cita, user?.uid || "", correoUsuario);
      })
      .sort((a, b) =>
        milisegundosDe(b.creadoEn || b.fecha || b.fechaCita)
        - milisegundosDe(a.creadoEn || a.fecha || a.fechaCita),
      ),
  };
  const medicamentosDirector = useColeccion(
    "medicamentos_usuario",
    rol === "admin_salud" && esDirectorEnte,
    "origen",
    "institucional",
  );
  const medicamentosMedico = useColeccionConFiltros(
    "medicamentos_usuario",
    rol === "admin_salud" && esMedico,
    [
      { campo: "prescritoPorUid", valor: user?.uid || "" },
      { campo: "asignadoAUid", valor: user?.uid || "" },
    ].filter((filtro) => filtro.valor !== undefined && filtro.valor !== null),
  );
  const medicamentosFarmaceutico = useColeccionConFiltros(
    "medicamentos_usuario",
    rol === "admin_salud" && esFarmaceutico,
    [
      { campo: "asignadoAUid", valor: user?.uid || "" },
      { campo: "asignadoAUid", valor: "" },
      ...(correoUsuario ? [{ campo: "asignadoACorreo", valor: correoUsuario }] : []),
    ].filter((filtro) => filtro.valor !== undefined && filtro.valor !== null),
  );
  const medicamentosFuente = esDirectorEnte
    ? medicamentosDirector
    : esMedico
      ? medicamentosMedico
      : medicamentosFarmaceutico;
  const medicamentos = {
    ...medicamentosFuente,
    registros: registrosDe(medicamentosFuente)
      .filter((medicamento) => medicamento && typeof medicamento === "object")
      .filter((medicamento) => {
        if (esDirectorEnte) return medicamento.origen === "institucional";
        if (esFarmaceutico) {
          return coincideAsignadoCuenta(medicamento, user?.uid || "", correoUsuario)
            || (!medicamento.asignadoAUid
              && !medicamento.asignadoACorreo
              && normalizarTexto(medicamento.asignadoAArea) === "farmacia");
        }
        if (esMedico) {
          return medicamento.origen === "institucional"
            && medicamento.prescritoPorUid === user?.uid;
        }
        return false;
      }),
  };
  const solicitudesReposicionDirector = useColeccion(
    "solicitudes_reposicion",
    rol === "admin_salud" && esDirectorEnte,
  );
  const solicitudesReposicionFarmaceutico = useColeccionConFiltros(
    "solicitudes_reposicion",
    rol === "admin_salud" && esFarmaceutico,
    [
      { campo: "asignadoAUid", valor: user?.uid || "" },
      { campo: "asignadoAUid", valor: "" },
      ...(correoUsuario ? [{ campo: "asignadoACorreo", valor: correoUsuario }] : []),
    ].filter((filtro) => filtro.valor !== undefined && filtro.valor !== null),
  );
  const solicitudesReposicionFuente = esDirectorEnte
    ? solicitudesReposicionDirector
    : solicitudesReposicionFarmaceutico;
  const solicitudesReposicion = {
    ...solicitudesReposicionFuente,
    registros: registrosDe(solicitudesReposicionFuente)
      .filter((solicitud) => solicitud && typeof solicitud === "object")
      .filter((solicitud) => {
        if (esDirectorEnte) return true;
        if (!esFarmaceutico) return false;
        return coincideAsignadoCuenta(solicitud, user?.uid || "", correoUsuario)
          || (solicitud.estado === "Pendiente"
            && !solicitud.asignadoAUid
            && !solicitud.asignadoACorreo);
      }),
  };
  const cuentasEnte = useColeccion(
    "usuarios",
    esDirectorEnte,
    "rol",
    rol === "admin_salud" ? ["admin_salud", "admin_farmacia"] : rol,
  );
  const registrosEspecialistas = registrosDe(especialistas)
    .filter((registro) => registro && typeof registro === "object");
  const doctoresDisponibles = registrosDe(cuentasEnte)
    .filter((cuenta) => cuenta && typeof cuenta === "object")
    .map((cuenta) => {
      const perfil = normalizarPerfilCuenta({ ...cuenta, id: cuenta.id });
      const especialista = registrosEspecialistas.find((registro) =>
        registro.usuarioUid === perfil.id || registro.id === perfil.id,
      );
      return {
        ...perfil,
        especialistaId: especialista?.id || "",
        especialistaRegistrado: Boolean(especialista),
        especialistaActivo: especialista?.activo,
      };
    })
    .filter((cuenta) => esCuentaMedica(cuenta)
      && cuenta.activo !== false
      && (!cuenta.especialistaRegistrado || cuenta.especialistaActivo === true))
    .sort((a, b) => String(a.nombre || "").localeCompare(String(b.nombre || "")));
  const auditoriaTramites = tramitesMunicipalesColaborador;
  const auditoriaReportes = reportes;
  const auditoriaCitas = citasMedico;
  const auditoriaMedicamentos = medicamentosFuente;
  const auditoriaReposiciones = solicitudesReposicionFarmaceutico;
  const [pestana, setPestana] = useState(rol === "admin_salud"
    ? esDirectorEnte ? "citas_salud" : esMedico ? "consultas" : "farmacia"
    : rol === "admin_municipal"
      ? esDirectorEnte ? "expedientes_municipales" : "mis_expedientes"
      : "tramites");
  const [subVistaMunicipal, setSubVistaMunicipal] = useState("reportes");
  const [gestion, setGestion] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [printPayload, setPrintPayload] = useState(null);
  const nombreEnteImpresion = {
    admin_municipal: "Municipalidad Cantonal",
    admin_salud: "Centro de Salud Integral",
  }[rol] || nombreEnte;
  const cargoInstitucional = rol === "admin_salud"
    ? esFarmaceutico
      ? "Farmacéutico"
      : esMedico
        ? perfilUsuario?.cargoArea || "Personal médico"
        : "Director del Centro de Salud Integral"
    : esColaboradorEnte
      ? "Colaborador Encargado"
      : "Administrador Principal";
  const cargoAuditoria = cargoDeUsuarioActual({
    rol,
    esDirectorEnte,
    esFarmaceutico,
    esMedico,
    perfilUsuario,
  });
  const responsable = {
    responsableNombre: perfilUsuario?.nombre
      || usuario?.displayName
      || usuario?.email?.split("@")[0]
      || "Funcionario Institucional",
    responsableCorreo: perfilUsuario?.correo || usuario?.email || "",
    responsableUid: usuario?.uid || "",
    responsableCargo: cargoAuditoria,
    enteResponsable: nombreEnteImpresion,
  };
  const usuariosPorClave = useMemo(() => {
    const mapa = new Map();
    const lista = registrosDe(cuentasEnte)
      .filter((cuenta) => cuenta && typeof cuenta === "object");
    lista.forEach((cuenta) => {
      const normalizada = normalizarPerfilCuenta(cuenta);
      mapa.set(normalizada.id, normalizada);
      if (normalizada.correo) {
        mapa.set(String(normalizada.correo).trim().toLocaleLowerCase(), normalizada);
      }
    });
    if (usuario?.uid) {
      mapa.set(usuario.uid, {
        ...(perfilUsuario || {}),
        id: usuario.uid,
        nombre: responsable.responsableNombre,
        correo: responsable.responsableCorreo,
        rol,
      });
    }
    return mapa;
  }, [rol, cuentasEnte.registros, usuario, perfilUsuario, responsable.responsableNombre, responsable.responsableCorreo]);

  useEffect(() => {
    if (rol !== "admin_salud" || !esDirectorEnte) return undefined;
    const comprobarVencimientos = () => {
      expirarCitasVencidas().catch((error) => {
        console.error("No se pudieron liberar las citas vencidas:", error);
        setAviso({ error: true, texto: "No se pudieron actualizar las citas vencidas." });
      });
    };
    comprobarVencimientos();
    const intervalo = window.setInterval(comprobarVencimientos, 60_000);
    return () => window.clearInterval(intervalo);
  }, [rol, esDirectorEnte]);

  const bandejasVisibles = useMemo(() => {
    const base = config?.bandejas || [];
    if (rol !== "admin_salud") return base;
    return [];
  }, [config, rol, esDirectorEnte, esMedico, esFarmaceutico]);

  const pestanas = useMemo(() => {
    if (rol === "admin_salud") {
      if (esDirectorEnte) {
        return [
          { id: "citas_salud", label: "Citas y Consultas" },
          { id: "farmacia", label: "Farmacia y Reposiciones" },
          { id: "personal_agenda", label: "Personal y Agenda" },
          { id: "auditoria", label: "Auditoría" },
        ];
      }
      if (esMedico) {
        return [
          { id: "consultas", label: "Mis Consultas" },
          { id: "auditoria", label: "Mi Bitácora" },
        ];
      }
      if (esFarmaceutico) {
        return [
          { id: "farmacia", label: "Bandeja de Farmacia" },
          { id: "auditoria", label: "Mi Bitácora" },
        ];
      }
    }
    if (rol === "admin_municipal") {
      return esDirectorEnte
        ? [
          { id: "expedientes_municipales", label: "Expedientes Municipales" },
          { id: "personal", label: "Personal del Ente" },
          { id: "auditoria", label: "Auditoría" },
        ]
        : [
          { id: "mis_expedientes", label: "Mis Expedientes" },
          { id: "auditoria", label: "Mi Bitácora" },
        ];
    }
    return [
      ...(config?.bandejas || []),
      { id: "auditoria", label: "Auditoría" },
      ...(esDirectorEnte ? [{ id: "cuentas", label: "Cuentas del Ente" }] : []),
    ];
  }, [config, rol, esDirectorEnte, esMedico, esFarmaceutico]);

  const configuracionesAuditoria = useMemo(() => {
    if (rol === "admin_salud") {
      if (esDirectorEnte) {
        return [
          { nombre: "citas_nutricionales", tipo: "cita", label: "Citas por Asignar", area: "Salud" },
          { nombre: "medicamentos_usuario", tipo: "medicamento", label: "Medicamentos institucionales", area: "Farmacia" },
          { nombre: "solicitudes_reposicion", tipo: "reposicion", label: "Reposiciones farmacéuticas", area: "Farmacia" },
          { nombre: "cuerpo_medico", tipo: "especialista", label: "Cuerpo Médico", area: "Salud" },
          { nombre: "horarios_salud", tipo: "agenda", label: "Agenda Médica", area: "Salud" },
        ];
      }
      if (esMedico) {
        return [
          { id: "citas", nombre: "citas_nutricionales", tipo: "cita", label: "Citas y Consultas", area: "Salud" },
          { nombre: "medicamentos_usuario", tipo: "medicamento", label: "Prescripciones", area: "Salud" },
        ];
      }
      if (esFarmaceutico) {
        return [
          { id: "medicamentos", nombre: "medicamentos_usuario", tipo: "medicamento", label: "Supervisión Farmacéutica", area: "Farmacia" },
          { nombre: "solicitudes_reposicion", tipo: "reposicion", label: "Reposiciones farmacéuticas", area: "Farmacia" },
        ];
      }
    }
    return [...(config?.bandejas || [])];
  }, [config, rol, esDirectorEnte, esMedico, esFarmaceutico]);

  useEffect(() => {
    if (!pestanas.some((opcion) => opcion.id === pestana)) {
      setPestana(pestanas[0]?.id || "auditoria");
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
    solicitudes_reposicion: solicitudesReposicion,
    cuerpo_medico: especialistas,
    horarios_salud: horariosSalud,
  };
  const datosAuditoriaPorNombre = esColaboradorEnte
    ? {
      ...datosPorNombre,
      tramites_comunidad: auditoriaTramites,
      reportes_infraestructura: auditoriaReportes,
      citas_nutricionales: auditoriaCitas,
      medicamentos_usuario: auditoriaMedicamentos,
      solicitudes_reposicion: auditoriaReposiciones,
    }
    : datosPorNombre;
  const bandejaActiva = bandejasVisibles.find((bandeja) => bandeja.id === pestana);
  const bandejasMunicipales = rol === "admin_municipal"
    ? (config?.bandejas || []).map((bandeja) => ({
      ...bandeja,
      cantidadActiva: (datosPorNombre[bandeja.nombre]?.registros || [])
        .filter((registro) => grupoEstado(estadoDe(registro, bandeja.tipo)) !== "resueltos").length,
    }))
    : [];
  const bandejaMunicipalActiva = bandejasMunicipales.find((bandeja) => bandeja.id === subVistaMunicipal)
    || bandejasMunicipales[0];
  const datosIndicadores = [
    ...bandejasVisibles.map((bandeja) => datosPorNombre[bandeja.nombre]),
    ...(rol === "admin_salud" && (esDirectorEnte || esMedico) ? [citas] : []),
    ...(rol === "admin_salud" && (esDirectorEnte || esFarmaceutico) ? [solicitudesReposicion, medicamentos] : []),
  ];
  const indicadoresCargando = datosIndicadores.some((datos) => datos?.cargando);
  const indicadoresError = datosIndicadores.some((datos) => datos?.error);
  const resumenCasos = datosIndicadores.reduce((resumen, datos) => {
    (datos?.registros || []).forEach((registro) => {
      resumen[grupoEstado(estadoDe(registro, "tramite"))] += 1;
    });
    return resumen;
  }, { pendientes: 0, proceso: 0, resueltos: 0 });
  const datosAuditoria = configuracionesAuditoria.map((fuente) => datosAuditoriaPorNombre[fuente.nombre]);
  const filasAuditoria = useMemo(
    () => filasDeAuditoria(
      configuracionesAuditoria,
      datosAuditoriaPorNombre,
      nombreEnteImpresion,
      user?.uid || "",
      correoUsuario,
      esColaboradorEnte,
      usuariosPorClave,
    ),
    [
      configuracionesAuditoria, datosAuditoriaPorNombre, tramites, reportes, citas, medicamentos,
      solicitudesReposicion, especialistas, horariosSalud, auditoriaTramites, auditoriaReportes,
      auditoriaCitas, auditoriaMedicamentos, auditoriaReposiciones, nombreEnteImpresion, user,
      correoUsuario, esColaboradorEnte, usuariosPorClave,
    ],
  );
  const auditoriaCargando = datosAuditoria.some((datos) => datos?.cargando);
  const auditoriaError = datosAuditoria.some((datos) => datos?.error);
  const impresionDisponible = !indicadoresCargando && !indicadoresError;
  function imprimir(tipo, titulo, extras = {}) {
    setPrintPayload({ tipo, titulo, emitidoEn: new Date(), ...extras, ...responsable });
  }

  function imprimirCierres(configBase) {
    const casos = (esColaboradorEnte
      ? datosAuditoriaPorNombre[configBase.nombre]?.registros || []
      : datosPorNombre[configBase.nombre]?.registros || [])
      .filter((registro) => casoCerrado(estadoDe(registro, configBase.tipo)))
      .filter((registro) => !esColaboradorEnte
        || coincideAsignadoCuenta(registro, user.uid, correoUsuario)
        || historialOrdenado(registro).some((movimiento) =>
          movimiento.responsableUid === user.uid || movimiento.userId === user.uid))
      .map((registro) => ({ config: configBase, registro }));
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
        correoUsuario,
        nombreEnte,
        rol,
        responsable,
        esDirectorEnte,
        esColaboradorEnte,
        esFarmaceutico,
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

  if (!esAdmin || !config || (rol === "admin_salud" && !esDirectorEnte && !esMedico && !esFarmaceutico)) {
    return <section className="page-container"><p role="alert">No tienes acceso a la gestión institucional.</p></section>;
  }

  return (
    <section className="page-container admin-page">
      <header className="admin-hero">
        <div>
          <span className="admin-eyebrow">Gestión institucional</span>
          <h1>Gestión Institucional</h1>
          <p>Revisión, evidencia y seguimiento de solicitudes ciudadanas.</p>
          <Link className="chat-acceso-admin" to="/admin/chats">Abrir bandeja de chats</Link>
        </div>
        <div className="admin-institution">
          <span>ENTE RESPONSABLE</span>
          <strong>{nombreEnte}</strong>
          <small>Cargo: {cargoInstitucional}</small>
          <small>Área a cargo: {esColaboradorEnte ? perfilUsuario?.cargoArea || (esFarmaceutico ? "Farmacia" : "Medicina General / Nutrición") : area || "Área institucional"}</small>
          <small>Persona a cargo: {perfilUsuario?.nombre || usuario?.displayName || usuario?.email?.split("@")[0] || "Funcionario Institucional"}</small>
          <small>{perfilUsuario?.correo || usuario?.email || ""}</small>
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
          <div>
            <BandejaCasos
              key={bandejaActiva.nombre}
              config={bandejaActiva}
              areaEnte={area}
              nombreEnte={nombreEnteImpresion}
              datos={datosPorNombre[bandejaActiva.nombre]}
              abrir={(configCaso, registro) => setGestion({ config: configCaso, registro })}
              onReabrir={manejarReapertura}
              mensajeError={aviso?.error ? aviso.texto : ""}
              imprimirTodos={imprimirCierres}
              imprimirCaso={imprimirComprobante}
              impresionDisponible={impresionDisponible}
              esDirectorEnte={esDirectorEnte}
              esColaboradorEnte={esColaboradorEnte}
              esFarmaceutico={esFarmaceutico}
              colaboradores={cuentasEnte.registros}
              datosAuditoria={datosAuditoriaPorNombre[bandejaActiva.nombre]}
              usuariosPorClave={usuariosPorClave}
              uid={user.uid}
              correoUsuario={correoUsuario}
            />
          </div>
        )}
        {bandejaMunicipalActiva && ["expedientes_municipales", "mis_expedientes"].includes(pestana) && (
          <BandejaCasos
            key={bandejaMunicipalActiva.nombre}
            config={bandejaMunicipalActiva}
            areaEnte={area}
            nombreEnte={nombreEnteImpresion}
            datos={datosPorNombre[bandejaMunicipalActiva.nombre]}
            abrir={(configCaso, registro) => setGestion({ config: configCaso, registro })}
            onReabrir={manejarReapertura}
            mensajeError={aviso?.error ? aviso.texto : ""}
            imprimirTodos={imprimirCierres}
            imprimirCaso={imprimirComprobante}
            impresionDisponible={impresionDisponible}
            esDirectorEnte={esDirectorEnte}
            esColaboradorEnte={esColaboradorEnte}
            esFarmaceutico={esFarmaceutico}
            colaboradores={cuentasEnte.registros}
            datosAuditoria={datosAuditoriaPorNombre[bandejaMunicipalActiva.nombre]}
            usuariosPorClave={usuariosPorClave}
            uid={user.uid}
            correoUsuario={correoUsuario}
            municipalTabs={bandejasMunicipales}
            subVistaMunicipal={subVistaMunicipal}
            onSubVistaMunicipalChange={setSubVistaMunicipal}
          />
        )}
        {pestana === "citas_salud" && rol === "admin_salud" && esDirectorEnte && (
          <CitasPorAsignarPanel
            citas={citas}
            doctores={doctoresDisponibles}
            responsable={responsable}
            turnosMedicos={turnosMedicos.registros}
          />
        )}
        {pestana === "farmacia" && rol === "admin_salud" && (esDirectorEnte || esFarmaceutico) && (
          <SupervisionFarmaceuticaPanel
            uid={user.uid}
            correoUsuario={correoUsuario}
            nombreEnte={nombreEnteImpresion}
            responsable={responsable}
            perfilUsuario={perfilUsuario}
            rol={rol}
            esDirectorEnte={esDirectorEnte}
            esFarmaceutico={esFarmaceutico}
            medicamentos={medicamentos}
            solicitudes={solicitudesReposicion}
            usuarios={cuentasEnte}
          />
        )}
        {pestana === "personal_agenda" && rol === "admin_salud" && esDirectorEnte && (
          <PersonalAgendaPanel
            rol={rol}
            nombreEnte={nombreEnte}
            uid={user.uid}
            esDirectorEnte={esDirectorEnte}
            correoUsuario={correoUsuario}
            especialistas={especialistas}
            citas={citas}
            doctores={doctoresDisponibles}
            turnosMedicos={turnosMedicos}
            onTurnoGuardado={guardarTurnoMedicoLocal}
            onTurnoEliminado={eliminarTurnoMedicoLocal}
          />
        )}
        {pestana === "personal" && rol === "admin_municipal" && esDirectorEnte && (
          <CuentasDelEnte rol={rol} nombreEnte={nombreEnte} uid={user.uid} esDirectorEnte={esDirectorEnte} />
        )}
        {pestana === "consultas" && rol === "admin_salud" && esMedico && (
          <ConsultasMedicasPanel
            citas={citas}
            uid={user.uid}
            correoUsuario={correoUsuario}
            responsable={responsable}
            catalogoMedicamentos={medicamentos.registros}
          />
        )}
        {pestana === "auditoria" && (
          <AuditoriaInstitucional
            filas={filasAuditoria}
            cargando={auditoriaCargando}
            error={auditoriaError}
            esDirectorEnte={esDirectorEnte}
            esMedico={esMedico}
            perfilUsuario={perfilUsuario}
            responsable={responsable}
            nombreEnte={nombreEnteImpresion}
            imprimir={(filas) => imprimir("auditoria", "Auditoría institucional", { filas })}
          />
        )}
      </div>

      {gestion && (
        <GestionCaso
          key={`${gestion.config.nombre}/${gestion.registro.id}`}
          gestion={gestion}
          uid={user.uid}
          correoUsuario={correoUsuario}
          rol={rol}
          nombreEnte={nombreEnteImpresion}
          responsable={responsable}
          perfilUsuario={perfilUsuario}
          bucket={gestion.config.tipo === "medicamento" || gestion.config.tipo === "reposicion" ? "medicamentos" : config.bucket}
          esDirectorEnte={esDirectorEnte}
          esColaboradorEnte={esColaboradorEnte}
          esMedico={esMedico}
          esFarmaceutico={esFarmaceutico}
          especialistas={rol === "admin_salud"
            ? especialistas.registros
            : []}
          citasProgramadas={rol === "admin_salud" ? citas.registros : []}
          horariosSalud={rol === "admin_salud" ? horariosSalud.registros : []}
          cerrar={() => setGestion(null)}
          guardar={(texto) => {
            setGestion(null);
            setAviso({ texto });
          }}
        />
      )}
      <AdminPrintDocument payload={printPayload} nombreEnte={nombreEnteImpresion} usuariosPorClave={usuariosPorClave} />
    </section>
  );
}
