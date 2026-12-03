import {
  addDoc, collection, deleteField, doc, getDoc, getDocs, onSnapshot, query,
  runTransaction, serverTimestamp, setDoc, updateDoc, where,
} from "firebase/firestore";
import { db } from "../../config/firebaseConfig";

export const COLECCION_CITAS = "citas_nutricionales";
export const COLECCION_ESPECIALISTAS = "cuerpo_medico";
export const COLECCION_HORARIOS = "horarios_salud";
export const COLECCION_ANTROPOMETRIA = "control_antropometrico";
export const COLECCION_METAS = "metas_hidratacion";
export const ESTADOS_CITA = ["Pendiente", "En Revisión", "Confirmada", "Atendida por Especialista", "Finalizada", "Rechazada", "Cancelada", "Expirada"];
export const PRIORIDADES_CITA = ["Normal", "Media", "Alta"];
export const TIPOS_FOTO_NUTRICION = ["Platillo diario", "Progreso físico"];
export const DIAS_SEMANA = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
export const HABITOS_BASE = [
  { id: "agua", texto: "Cumplir meta diaria de agua", dias: Array(7).fill(false) },
  { id: "frutas", texto: "Consumir 5 porciones de frutas y verduras", dias: Array(7).fill(false) },
  { id: "azucar", texto: "Evitar bebidas azucaradas", dias: Array(7).fill(false) },
  { id: "actividad", texto: "Realizar 30 min de actividad física", dias: Array(7).fill(false) },
];

export const CLINICAS_SUGERIDAS = [
  { id: "orotina", nombre: "Clínica Nutricional Orotina", direccion: "Costado norte del Parque de Orotina, Alajuela", lat: 9.9114, lng: -84.5242 },
  { id: "puntarenas", nombre: "Centro de Bienestar Pacífico", direccion: "Paseo de los Turistas, Puntarenas", lat: 9.9763, lng: -84.8384 },
  { id: "sanjose", nombre: "Centro Integral San José", direccion: "Av. 2, Calle 14, Hospital, San José", lat: 9.9326, lng: -84.0875 },
  { id: "alajuela", nombre: "Consultorio Alajuela Centro", direccion: "150 m sur de la Catedral, Alajuela", lat: 10.0162, lng: -84.2116 },
];

const RANGOS_IMC = [
  [18.5, "Bajo peso", "warn"],
  [25, "Peso normal", "ok"],
  [30, "Sobrepeso", "warn"],
  [35, "Obesidad grado I", "high"],
  [40, "Obesidad grado II", "high"],
];

export const normalizarTexto = (v) =>
  String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

const historialComoLista = (historial) => Array.isArray(historial)
  ? historial
  : historial && typeof historial === "object"
    ? Object.values(historial)
    : [];

export const numeroValido = (v) => {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

export function cuposLibres(horario) {
  const reservados = Number(horario?.cuposReservados) || 0;
  const disponibles = horario?.cuposTotales !== undefined
    ? Number(horario.cuposDisponibles)
    : Number(horario?.cuposDisponibles) - reservados;
  return Math.max(0, Number.isFinite(disponibles) ? disponibles : 0);
}

export function agruparFranjasDisponibles(horarios) {
  const grupos = new Map();
  horarios.forEach((horario) => {
    if (!horario.fecha || !horario.hora) return;
    const clave = `${horario.fecha}_${horario.hora}`;
    if (!grupos.has(clave)) {
      grupos.set(clave, {
        clave,
        fecha: horario.fecha,
        hora: horario.hora,
        horarios: [],
        cuposDisponibles: 0,
      });
    }
    const grupo = grupos.get(clave);
    grupo.horarios.push(horario);
    grupo.cuposDisponibles += cuposLibres(horario);
  });
  return [...grupos.values()]
    .map((grupo) => ({
      ...grupo,
      horarios: grupo.horarios.slice().sort((a, b) => String(a.id).localeCompare(String(b.id))),
    }))
    .sort((a, b) => `${a.fecha}T${a.hora}`.localeCompare(`${b.fecha}T${b.hora}`));
}

export function crearHorarioId(fecha, hora, doctorId) {
  return `${fecha}_${String(hora || "").replace(":", "")}_${doctorId}`;
}

function fechaHoyLocal() {
  const hoy = new Date();
  const anio = hoy.getFullYear();
  const mes = String(hoy.getMonth() + 1).padStart(2, "0");
  const dia = String(hoy.getDate()).padStart(2, "0");
  return `${anio}-${mes}-${dia}`;
}

function horarioAunFuturo(horario) {
  const hoy = fechaHoyCR();
  if (!horario.fecha || horario.fecha < hoy) return false;
  if (horario.fecha > hoy) return true;
  const horaActual = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Costa_Rica",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date());
  return String(horario.hora || "") > horaActual;
}

export const nivelImc = (imc) => {
  const n = numeroValido(imc);
  if (n === null) return "pending";
  return RANGOS_IMC.find(([tope]) => n < tope)?.[2] || "high";
};

export function calcularIMC(pesoKg, estaturaM) {
  const peso = numeroValido(pesoKg);
  const est = numeroValido(estaturaM);
  if (peso === null || est === null || peso <= 0 || est <= 0) return null;
  const imc = Number((peso / (est * est)).toFixed(1));
  const [, categoria, nivel] = RANGOS_IMC.find(([tope]) => imc < tope) || [0, "Obesidad grado III", "high"];
  return { imc, categoria, nivel };
}

export function analizarCancelacion(fechaCita, horaCita) {
  const hora = /^\d{2}:\d{2}$/.test(String(horaCita || "")) ? horaCita : "08:00";
  const tiempo = fechaCita ? new Date(`${fechaCita}T${hora}:00-06:00`).getTime() : NaN;
  if (!Number.isFinite(tiempo)) return { tardia: false, texto: "" };
  const diffMs = tiempo - Date.now();
  const horas = diffMs / 3_600_000;
  if (diffMs <= 0) return { tardia: true, texto: "la hora programada ya inició o venció" };
  const mins = Math.max(1, Math.round(horas * 60));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const restante = h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
  return { tardia: horas < 24, texto: `faltan ${restante} para esta cita` };
}

export function formatearFechaCita(fechaCita, horaCita) {
  if (!fechaCita) return "Sin fecha";
  const hora = /^\d{2}:\d{2}$/.test(String(horaCita || "")) ? horaCita : "08:00";
  const fecha = new Date(`${fechaCita}T${hora}:00-06:00`);
  if (!Number.isFinite(fecha.getTime())) return fechaCita;
  const texto = new Intl.DateTimeFormat("es-CR", { dateStyle: "medium", timeZone: "America/Costa_Rica" }).format(fecha);
  return horaCita ? `${texto} · ${horaCita}` : texto;
}

export function claseEstadoCita(estado) {
  const norm = normalizarTexto(estado);
  if (["finalizada", "completada", "resuelta", "cerrada"].includes(norm)) return "is-completed";
  if (["cancelada", "rechazada", "expirada"].includes(norm)) return "is-cancelled";
  if (["en revision", "en atencion", "confirmada", "atendida por especialista"].includes(norm)) return "is-progress";
  return "is-pending";
}

export function urlsMapa(latitud, longitud) {
  const lat = numeroValido(latitud);
  const lng = numeroValido(longitud);
  if (lat === null || lng === null) return { embed: "", externo: "" };
  const d = 0.008;
  const bbox = [lng - d, lat - d, lng + d, lat + d].map((n) => n.toFixed(5)).join("%2C");
  return {
    embed: `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat.toFixed(5)}%2C${lng.toFixed(5)}`,
    externo: `https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lng.toFixed(5)}#map=16/${lat.toFixed(5)}/${lng.toFixed(5)}`,
  };
}

export function validarFormularioCita(form) {
  if (!["Nutrición", "Nutrición Clínica", "Medicina General"].includes(form.tipoConsulta)) return "Selecciona el tipo de consulta.";
  if (!PRIORIDADES_CITA.includes(form.prioridad)) return "Selecciona la prioridad de atención.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(form.fecha || "")) || form.fecha < fechaHoyCR()) {
    return "Selecciona una fecha válida a partir de hoy.";
  }
  if (!/^\d{2}:\d{2}$/.test(String(form.horaDesde || ""))
    || !/^\d{2}:\d{2}$/.test(String(form.horaHasta || ""))
    || form.horaHasta <= form.horaDesde) {
    return "La hora disponible hasta debe ser posterior a la hora disponible desde.";
  }
  if (!String(form.motivo || "").trim()) return "Escribe el motivo de la consulta.";
  return "";
}

export function observarCitas(uid, recibir, fallar) {
  if (!uid) return () => {};
  const unsubscribe = onSnapshot(
    query(collection(db, COLECCION_CITAS), where("userId", "==", uid)),
    (snap) => recibir(
      snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => `${b.fechaCita || ""}T${b.horaCita || "00:00"}`.localeCompare(`${a.fechaCita || ""}T${a.horaCita || "00:00"}`)),
    ),
    fallar,
  );
  const unsubscribeExpiraciones = observarExpiraciones(fallar);
  return () => {
    unsubscribe();
    unsubscribeExpiraciones();
  };
}

function observarExpiraciones(fallar) {
  const comprobar = () => {
    expirarCitasVencidas().catch((error) => {
      console.error("No se pudieron liberar las citas vencidas:", error);
      fallar?.(error);
    });
  };
  comprobar();
  const intervalo = setInterval(comprobar, 60_000);
  return () => clearInterval(intervalo);
}

export const observarEspecialistas = (recibir, fallar) =>
  onSnapshot(
    collection(db, COLECCION_ESPECIALISTAS),
    (s) => recibir(s.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(a.nombre || "").localeCompare(String(b.nombre || ""), "es"))),
    fallar,
  );

export const observarHorariosSalud = (recibir, fallar) =>
  (() => {
    const unsubscribeHorarios = onSnapshot(
      collection(db, COLECCION_HORARIOS),
      (snapshot) => {
        const hoyLocal = fechaHoyLocal();
        const lista = snapshot.docs
          .map((documento) => ({ id: documento.id, ...documento.data() }))
          .filter((horario) => horario.activo !== false
            && Number(horario.cuposDisponibles) > 0
            && cuposLibres(horario) > 0
            && String(horario.fecha || "") >= hoyLocal)
          .sort((a, b) => `${a.fecha || ""}T${a.hora || ""}`.localeCompare(`${b.fecha || ""}T${b.hora || ""}`));
        recibir(lista);
      },
      fallar,
    );
    const unsubscribeExpiraciones = observarExpiraciones(fallar);
    return () => {
      unsubscribeHorarios();
      unsubscribeExpiraciones();
    };
  })();

export const observarAntropometria = (uid, recibir, fallar) => {
  if (!uid) return () => {};
  return onSnapshot(
    query(collection(db, COLECCION_ANTROPOMETRIA), where("userId", "==", uid)),
    (snapshot) => recibir(
      snapshot.docs.map((registro) => ({ id: registro.id, ...registro.data() }))
        .sort((a, b) => {
          const tiempoA = a.fechaHoraIso ? new Date(a.fechaHoraIso).getTime() : a.creadoEn?.toDate?.().getTime() || 0;
          const tiempoB = b.fechaHoraIso ? new Date(b.fechaHoraIso).getTime() : b.creadoEn?.toDate?.().getTime() || 0;
          return tiempoB - tiempoA || String(b.fechaDia || b.fecha || "").localeCompare(String(a.fechaDia || a.fecha || ""));
        }),
    ),
    fallar,
  );
};

export async function guardarEspecialista(especialista, id = null) {
  const datos = {
    nombre: String(especialista.nombre || "").trim(),
    especialidad: especialista.especialidad,
    codigoProfesional: String(especialista.codigoProfesional || "").trim(),
    activo: especialista.activo !== false,
    actualizadoEn: serverTimestamp(),
  };
  if (!datos.nombre || !datos.codigoProfesional || !["Nutrición", "Medicina General"].includes(datos.especialidad)) {
    throw new Error("Completa el nombre, la especialidad y el código profesional.");
  }
  if (id) {
    await updateDoc(doc(db, COLECCION_ESPECIALISTAS, id), datos);
    return id;
  }
  const ref = await addDoc(collection(db, COLECCION_ESPECIALISTAS), {
    ...datos,
    creadoEn: serverTimestamp(),
  });
  return ref.id;
}

export async function guardarHorariosSalud(horarios, uid) {
  const entradas = [...new Map(horarios
    .filter((horario) => horario.fecha && horario.hora && horario.doctorId)
    .map((horario) => [`${horario.fecha}_${horario.hora}_${horario.doctorId}`, horario])).values()];
  if (!entradas.length) throw new Error("Selecciona un especialista, fechas y franjas horarias.");
  await expirarCitasVencidas();
  const fechas = [...new Set(entradas.map((horario) => horario.fecha))];
  const citasPorFecha = new Map(await Promise.all(fechas.map(async (fecha) => {
    const snapshot = await getDocs(query(collection(db, COLECCION_CITAS), where("fechaCita", "==", fecha)));
    return [fecha, snapshot.docs.map((cita) => ({ id: cita.id, ...cita.data() }))];
  })));
  const estadosActivos = new Set(["Pendiente", "Confirmada"]);
  const contarReservasActivas = (fecha, hora, doctorId) => (citasPorFecha.get(fecha) || []).filter((cita) =>
    cita.fechaCita === fecha
    && cita.horaCita === hora
    && (cita.horarioDoctorId === doctorId
      || cita.doctorAsignadoId === doctorId
      || !cita.horarioDoctorId && !cita.doctorAsignadoId)
    && estadosActivos.has(cita.estado)
    && !(cita.estado === "Pendiente" && Number(cita.expiraEn) <= Date.now()),
  ).length;

  for (const horario of entradas) {
    const cuposTotales = Number(horario.cuposTotales ?? horario.cuposDisponibles);
    if (!Number.isInteger(cuposTotales) || cuposTotales < 1 || cuposTotales > 20) {
      throw new Error("La capacidad de cada franja debe ser un número entero entre 1 y 20.");
    }
    if (!horario.doctorNombre || !horario.especialidad) {
      throw new Error("Selecciona un especialista activo para cada franja.");
    }
    if (contarReservasActivas(horario.fecha, horario.hora, horario.doctorId) > cuposTotales) {
      throw new Error(`No se puede reducir ${horario.fecha} a las ${horario.hora}: hay más citas activas que cupos.`);
    }
  }

  for (let inicio = 0; inicio < entradas.length; inicio += 8) {
    const grupo = entradas.slice(inicio, inicio + 8);
    await Promise.all(grupo.map((horario) => runTransaction(db, async (transaction) => {
      const referencia = doc(db, COLECCION_HORARIOS, crearHorarioId(horario.fecha, horario.hora, horario.doctorId));
      const especialistaRef = doc(db, COLECCION_ESPECIALISTAS, horario.doctorId);
      const [snapshot, citas, especialistaSnapshot] = await Promise.all([
        transaction.get(referencia),
        transaction.get(query(
          collection(db, COLECCION_CITAS),
          where("fechaCita", "==", horario.fecha),
        )),
        transaction.get(especialistaRef),
      ]);
      if (!especialistaSnapshot.exists() || especialistaSnapshot.data().activo !== true) {
        throw new Error("El especialista seleccionado ya no está activo.");
      }
      const reservasActivas = citas.docs.filter((cita) => {
        const datos = cita.data();
        return datos.horaCita === horario.hora
          && (datos.horarioDoctorId === horario.doctorId
            || datos.doctorAsignadoId === horario.doctorId
            || !datos.horarioDoctorId && !datos.doctorAsignadoId)
          && estadosActivos.has(datos.estado)
          && !(datos.estado === "Pendiente" && Number(datos.expiraEn) <= Date.now());
      }).length;
      const cuposTotales = Number(horario.cuposTotales ?? horario.cuposDisponibles);
      if (reservasActivas > cuposTotales) {
        throw new Error(`No se puede reducir ${horario.fecha} a las ${horario.hora}: hay ${reservasActivas} citas activas.`);
      }
      const datos = {
        fecha: horario.fecha,
        hora: horario.hora,
        doctorId: horario.doctorId,
        doctorNombre: especialistaSnapshot.data().nombre || horario.doctorNombre,
        especialidad: especialistaSnapshot.data().especialidad || horario.especialidad,
        cuposTotales,
        cuposReservados: reservasActivas,
        cuposDisponibles: Math.max(0, cuposTotales - reservasActivas),
        activo: true,
        creadoPor: uid,
        responsableNombre: horario.responsableNombre || "",
        responsableCorreo: horario.responsableCorreo || "",
        responsableUid: horario.responsableUid || uid || "",
        enteResponsable: horario.enteResponsable || "Centro de Salud",
        actualizadoEn: serverTimestamp(),
      };
      if (!snapshot.exists()) datos.creadoEn = serverTimestamp();
      else datos.eliminadoEn = deleteField();
      transaction.set(referencia, datos, { merge: true });
    })));
  }
}

async function obtenerReservasActivas(transaction, horario, horarioId) {
  const citas = await transaction.get(query(
    collection(db, COLECCION_CITAS),
    where("fechaCita", "==", horario.fecha),
  ));
  const estadosActivos = new Set(["Pendiente", "Confirmada"]);
  return citas.docs.filter((documento) => {
    const cita = documento.data();
    const coincideFranja = cita.horarioId === horarioId
      || (cita.horaCita === horario.hora
        && (cita.horarioDoctorId === horario.doctorId
          || cita.doctorAsignadoId === horario.doctorId
          || (!cita.horarioDoctorId && !cita.doctorAsignadoId)));
    return coincideFranja
      && estadosActivos.has(cita.estado)
      && !(cita.estado === "Pendiente" && Number(cita.expiraEn) <= Date.now());
  }).length;
}

export async function actualizarCuposHorario(horarioId, cuposTotales) {
  const capacidad = Number(cuposTotales);
  if (!Number.isInteger(capacidad) || capacidad < 1 || capacidad > 20) {
    throw new Error("Los cupos deben ser un número entero entre 1 y 20.");
  }
  const referencia = doc(db, COLECCION_HORARIOS, horarioId);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(referencia);
    if (!snapshot.exists() || snapshot.data().activo === false) {
      throw new Error("La franja ya no está publicada.");
    }
    const horario = snapshot.data();
    const reservas = await obtenerReservasActivas(transaction, horario, horarioId);
    if (reservas > capacidad) {
      throw new Error(`No se puede reducir la capacidad: hay ${reservas} citas reservadas.`);
    }
    transaction.update(referencia, {
      cuposTotales: capacidad,
      cuposReservados: reservas,
      cuposDisponibles: capacidad - reservas,
      actualizadoEn: serverTimestamp(),
    });
  });
}

export async function eliminarHorarioSalud(horarioId) {
  const referencia = doc(db, COLECCION_HORARIOS, horarioId);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(referencia);
    if (!snapshot.exists() || snapshot.data().activo === false) {
      throw new Error("La franja ya no está publicada.");
    }
    const horario = snapshot.data();
    const reservas = await obtenerReservasActivas(transaction, horario, horarioId);
    if (reservas > 0) {
      throw new Error(`No se puede eliminar la franja: hay ${reservas} citas reservadas.`);
    }
    transaction.update(referencia, {
      activo: false,
      cuposReservados: 0,
      cuposDisponibles: 0,
      eliminadoEn: serverTimestamp(),
      actualizadoEn: serverTimestamp(),
    });
  });
}

export async function obtenerCitaPorId(citaId) {
  const snap = await getDoc(doc(db, COLECCION_CITAS, citaId));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function guardarCita(uid, payload, citaId = null) {
  const nombre = String(payload.nombrePaciente || "").trim();
  const motivo = String(payload.motivo || "").trim();
  const validacion = validarFormularioCita(payload);
  if (!uid || !nombre || validacion) {
    throw new Error(validacion || "No se pudo identificar al ciudadano que solicita la cita.");
  }
  const fecha = String(payload.fecha || "");
  const tipoConsulta = payload.tipoConsulta;
  const horaDesde = String(payload.horaDesde || "");
  const horaHasta = String(payload.horaHasta || "");
  const entradaHistorial = {
    estado: "Pendiente",
    observacion: "Solicitud enviada por el ciudadano.",
    fecha: new Date().toISOString(),
    responsableUid: uid,
    responsableNombre: nombre,
    responsableCorreo: String(payload.correoPaciente || "").trim(),
    responsableCargo: "Ciudadano",
  };
  const datos = {
    usuarioId: uid,
    usuarioNombre: nombre,
    usuarioCorreo: String(payload.correoPaciente || "").trim(),
    userId: uid,
    nombrePaciente: nombre,
    pacienteNombre: nombre,
    area: "Nutrición",
    tipoConsulta,
    prioridad: payload.prioridad,
    fecha,
    fechaCita: fecha,
    horaDesde,
    horaHasta,
    disponibilidadPaciente: `${horaDesde} - ${horaHasta}`,
    horaCita: "",
    horaAsignada: "",
    fechaAsignada: "",
    motivo,
    descripcion: motivo,
    estado: "Pendiente",
    doctorAsignadoId: "",
    doctorAsignadoNombre: "",
    doctorAsignado: "",
    doctorEspecialidad: "",
    asignadoAUid: "",
    asignadoANombre: "",
    asignadoACorreo: "",
    asignadoAArea: "",
    actualizadoEn: serverTimestamp(),
  };

  if (citaId) {
    const referencia = doc(db, COLECCION_CITAS, citaId);
    const snapshot = await getDoc(referencia);
    const actual = snapshot.exists() ? snapshot.data() : null;
    if (!actual || (actual.usuarioId || actual.userId) !== uid || actual.estado !== "Pendiente") {
      throw new Error("Solo puedes actualizar una solicitud pendiente de tu perfil.");
    }
    await updateDoc(referencia, {
      ...datos,
      historial: [...historialComoLista(actual.historial), entradaHistorial],
    });
    return citaId;
  }

  const referencia = await addDoc(collection(db, COLECCION_CITAS), {
    ...datos,
    historial: [entradaHistorial],
    creadoEn: serverTimestamp(),
  });
  return referencia.id;
}

export async function cancelarCita(citaId, motivoCancelacion = "", uid) {
  await expirarCitasVencidas();
  return runTransaction(db, async (transaction) => {
    const citaRef = doc(db, COLECCION_CITAS, citaId);
    const citaSnapshot = await transaction.get(citaRef);
    if (!citaSnapshot.exists()) throw new Error("La cita ya no existe.");
    const cita = citaSnapshot.data();
    if (!uid || (cita.usuarioId || cita.userId) !== uid) throw new Error("No tienes permiso para cancelar esta cita.");
    if (!["Pendiente", "Confirmada"].includes(cita.estado)) {
      throw new Error("Solo puedes cancelar citas Pendientes o Confirmadas.");
    }
    const horarioRef = cita.horarioId ? doc(db, COLECCION_HORARIOS, cita.horarioId) : null;
    const horarioSnapshot = horarioRef ? await transaction.get(horarioRef) : null;
    const agendaId = cita.agendaMedicaId
      || (cita.doctorAsignadoId && (cita.fechaAsignada || cita.fechaCita || cita.fecha)
        && (cita.horaAsignada || cita.horaCita)
        ? `${cita.doctorAsignadoId}_${cita.fechaAsignada || cita.fechaCita || cita.fecha}_${String(cita.horaAsignada || cita.horaCita).replace(":", "")}`
        : "");
    const agendaRef = agendaId ? doc(db, "agenda_medica", agendaId) : null;
    const agendaSnapshot = agendaRef ? await transaction.get(agendaRef) : null;
    transaction.update(citaRef, {
      estado: "Cancelada",
      motivoCancelacion: motivoCancelacion.trim(),
      canceladaEn: serverTimestamp(),
      actualizadoEn: serverTimestamp(),
      historial: [
        ...historialComoLista(cita.historial),
        {
          estado: "Cancelada",
          observacion: motivoCancelacion.trim() || "Cita cancelada por el ciudadano.",
          fecha: new Date().toISOString(),
          tipoEvento: "cancelacion_ciudadana",
          responsableUid: uid,
        },
      ],
    });
    if (horarioSnapshot?.exists()) {
      const horario = horarioSnapshot.data();
      const total = Number(horario.cuposTotales ?? horario.cuposDisponibles) || 0;
      const reservados = Number(horario.cuposReservados) || 0;
      const libres = horario.cuposTotales !== undefined
        ? Number(horario.cuposDisponibles) || 0
        : Math.max(0, total - reservados);
      transaction.update(horarioRef, {
        cuposTotales: total,
        cuposReservados: Math.max(0, reservados - 1),
        cuposDisponibles: Math.min(total, libres + 1),
        actualizadoEn: serverTimestamp(),
      });
    }
    if (agendaSnapshot?.exists()) {
      transaction.update(agendaRef, {
        activo: false,
        estado: "Cancelada",
        actualizadoEn: serverTimestamp(),
      });
    }
  });
}

export async function reprogramarCita(citaId, horarioId, uid) {
  void citaId;
  void horarioId;
  void uid;
  throw new Error("Las citas confirmadas no se pueden reprogramar desde el perfil ciudadano.");
}

export async function expirarCitasVencidas() {
  const pendientes = await getDocs(query(
    collection(db, COLECCION_CITAS),
    where("estado", "==", "Pendiente"),
  ));
  const vencidas = pendientes.docs
    .filter((cita) => Number(cita.data().expiraEn) > 0 && Number(cita.data().expiraEn) <= Date.now())
    .map((cita) => cita.id);
  for (let inicio = 0; inicio < vencidas.length; inicio += 10) {
    await Promise.all(vencidas.slice(inicio, inicio + 10).map((citaId) =>
      runTransaction(db, async (transaction) => {
        const citaRef = doc(db, COLECCION_CITAS, citaId);
        const citaSnapshot = await transaction.get(citaRef);
        if (!citaSnapshot.exists()) return;
        const cita = citaSnapshot.data();
        if (cita.estado !== "Pendiente" || Number(cita.expiraEn) > Date.now()) return;
        const horarioRef = cita.horarioId ? doc(db, COLECCION_HORARIOS, cita.horarioId) : null;
        const horarioSnapshot = horarioRef ? await transaction.get(horarioRef) : null;
        transaction.update(citaRef, {
          estado: "Expirada",
          expiradaEn: serverTimestamp(),
          actualizadoEn: serverTimestamp(),
          historial: [
            ...historialComoLista(cita.historial),
            {
              estado: "Expirada",
              observacion: "La solicitud pendiente venció y liberó su espacio.",
              fecha: new Date().toISOString(),
              tipoEvento: "expiracion",
            },
          ],
        });
        if (horarioSnapshot?.exists()) {
          const horario = horarioSnapshot.data();
          const total = Number(horario.cuposTotales ?? horario.cuposDisponibles) || 0;
          const reservados = Number(horario.cuposReservados) || 0;
          const libres = horario.cuposTotales !== undefined
            ? Number(horario.cuposDisponibles) || 0
            : Math.max(0, total - reservados);
          transaction.update(horarioRef, {
            cuposTotales: total,
            cuposReservados: Math.max(0, reservados - 1),
            cuposDisponibles: Math.min(total, libres + 1),
            actualizadoEn: serverTimestamp(),
          });
        }
      }),
    ));
  }
  return vencidas.length;
}

export async function guardarAntropometria({
  userId, peso, estaturaCm, registradoPor, registradoPorUid,
  doctorAsignado, doctorAsignadoId, doctorAsignadoNombre, citaId = "",
}) {
  const pesoKg = numeroValido(peso);
  const alturaCm = numeroValido(estaturaCm);
  if (!userId || pesoKg === null || pesoKg < 20 || pesoKg > 350) {
    throw new Error("Ingresa un peso entre 20 y 350 kg.");
  }
  if (alturaCm === null || alturaCm < 50 || alturaCm > 250) {
    throw new Error("Ingresa una estatura entre 50 y 250 cm.");
  }
  const nombreDoctor = String(doctorAsignadoNombre || doctorAsignado || "").trim();
  if (!nombreDoctor || !doctorAsignadoId) throw new Error("Selecciona al especialista que registra la medición.");
  const estaturaM = Number((alturaCm / 100).toFixed(4));
  const calc = calcularIMC(pesoKg, estaturaM);
  const fecha = fechaHoyCR();
  if (!citaId || !registradoPorUid) {
    throw new Error("La medición debe vincularse con una cita clínica y un funcionario autenticado.");
  }
  const citaRef = doc(db, COLECCION_CITAS, citaId);
  const datos = {
    userId,
    citaId: String(citaId || ""),
    peso: pesoKg,
    estaturaCm: alturaCm,
    estatura: estaturaM,
    imc: calc.imc,
    categoriaImc: calc.categoria,
    registradoPor,
    registradoPorUid,
    registradoPorUid,
    doctorAsignado: nombreDoctor,
    doctorAsignadoNombre: nombreDoctor,
    doctorAsignadoId,
    fecha,
    fechaDia: fecha,
    creadoEn: serverTimestamp(),
    fechaHoraIso: new Date().toISOString(),
  };
  const citaSnapshot = await getDoc(citaRef);
  if (!citaSnapshot.exists()) throw new Error("La cita vinculada ya no está disponible.");
  const cita = citaSnapshot.data();
  if (cita.estado !== "Confirmada") {
    throw new Error("Solo se puede registrar antropometría en una cita confirmada.");
  }
  if ((cita.userId || cita.usuarioId) !== userId) {
    throw new Error("La cita no corresponde al paciente seleccionado.");
  }
  if (cita.asignadoAUid !== registradoPorUid) {
    throw new Error("Solo el especialista asignado puede registrar esta medición.");
  }
  const funcionarioSnapshot = await getDoc(doc(db, "usuarios", registradoPorUid));
  const funcionario = funcionarioSnapshot.exists() ? funcionarioSnapshot.data() : null;
  const areaFuncionario = normalizarTexto(funcionario?.cargoArea);
  if (!funcionario
    || funcionario.activo === false
    || funcionario.rol !== "admin_salud"
    || funcionario.nivelInstitucional !== "colaborador"
    || (!areaFuncionario.includes("medicina") && !areaFuncionario.includes("nutricion"))) {
    throw new Error("Solo el personal médico activo puede registrar mediciones clínicas.");
  }
  const citaDoctorId = cita.doctorAsignadoId || "";
  const citaDoctorNombre = cita.doctorAsignadoNombre || cita.doctorAsignado || "";
  if (citaDoctorId ? citaDoctorId !== doctorAsignadoId : citaDoctorNombre !== nombreDoctor) {
    throw new Error("La medición debe quedar vinculada al especialista asignado a la cita.");
  }
  const medicionesExistentes = await getDocs(query(
    collection(db, COLECCION_ANTROPOMETRIA),
    where("citaId", "==", citaId),
  ));
  if (medicionesExistentes.empty) {
    const referencia = await addDoc(collection(db, COLECCION_ANTROPOMETRIA), datos);
    return referencia.id;
  }
  const referencia = doc(db, COLECCION_ANTROPOMETRIA, medicionesExistentes.docs[0].id);
  await updateDoc(referencia, datos);
  return referencia.id;
}

export const fechaHoyCR = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Costa_Rica" }).format(new Date());

export function calcularMetaHidratacion(pesoKg) {
  const peso = numeroValido(pesoKg);
  if (peso === null || peso < 20 || peso > 350) return null;
  const litrosMeta = Number((peso * 0.035).toFixed(2));
  const vasosMeta = Math.max(1, Math.ceil((litrosMeta * 1000) / 250));
  return { peso, litrosMeta, vasosMeta };
}

export function observarMetasHidratacion(uid, recibir, fallar) {
  if (!uid) return () => {};
  return onSnapshot(
    query(collection(db, COLECCION_METAS), where("userId", "==", uid)),
    (snap) => recibir(
      snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => String(b.fecha || "").localeCompare(String(a.fecha || ""))),
    ),
    fallar,
  );
}

export function guardarMetaHidratacion(uid, fecha, payload, esNuevo = false) {
  const ref = doc(db, COLECCION_METAS, `${uid}_${fecha}`);
  const data = { ...payload, userId: uid, fecha, actualizadoEn: serverTimestamp() };
  if (esNuevo) data.creadoEn = serverTimestamp();
  return setDoc(ref, data, { merge: true });
}
