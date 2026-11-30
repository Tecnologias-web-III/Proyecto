import {
  addDoc, collection, deleteDoc, doc, getDoc, onSnapshot, query,
  serverTimestamp, setDoc, updateDoc, where,
} from "firebase/firestore";
import { db } from "../../config/firebaseConfig";

export const COLECCION_CITAS = "citas_nutricionales";
export const COLECCION_ESPECIALISTAS = "especialistas_nutricion";
export const COLECCION_METAS = "metas_hidratacion";
export const ESTADOS_CITA = ["Pendiente", "Completada", "Cancelada"];
export const PRIORIDADES_CITA = ["Baja", "Media", "Alta"];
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

export const numeroValido = (v) => {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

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
  if (["completada", "resuelta", "cerrada"].includes(norm)) return "is-completed";
  if (["cancelada", "rechazada"].includes(norm)) return "is-cancelled";
  if (["en revision", "en atencion"].includes(norm)) return "is-progress";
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
  const peso = numeroValido(form.peso);
  const est = numeroValido(form.estatura);
  if ((form.peso !== "" && form.estatura === "") || (form.peso === "" && form.estatura !== "")) {
    return "Para calcular el IMC debes ingresar tanto el peso (kg) como la estatura (m).";
  }
  if (peso !== null && (peso < 20 || peso > 350)) return "Ingresa un peso válido entre 20 kg y 350 kg.";
  if (est !== null && (est < 0.5 || est > 2.5)) return "Ingresa la estatura en metros (ej. 1.70, entre 0.50 y 2.50).";
  const lat = numeroValido(form.latitud);
  const lng = numeroValido(form.longitud);
  if ((form.latitud !== "" && (lat === null || lat < -90 || lat > 90)) ||
      (form.longitud !== "" && (lng === null || lng < -180 || lng > 180))) {
    return "Las coordenadas de la clínica no tienen un formato válido.";
  }
  return "";
}

export function observarCitas(uid, recibir, fallar) {
  if (!uid) return () => {};
  return onSnapshot(
    query(collection(db, COLECCION_CITAS), where("userId", "==", uid)),
    (snap) => recibir(
      snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => `${b.fechaCita || ""}T${b.horaCita || "00:00"}`.localeCompare(`${a.fechaCita || ""}T${a.horaCita || "00:00"}`)),
    ),
    fallar,
  );
}

export const observarEspecialistas = (recibir, fallar) =>
  onSnapshot(collection(db, COLECCION_ESPECIALISTAS), (s) => recibir(s.docs.map((d) => ({ id: d.id, ...d.data() }))), fallar);

export async function obtenerCitaPorId(citaId) {
  const snap = await getDoc(doc(db, COLECCION_CITAS, citaId));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function guardarCita(uid, payload, citaId = null) {
  const paciente = String(payload.nombrePaciente || "").trim();
  const especialista = String(payload.nombreEspecialista || "").trim();
  const motivo = String(payload.motivo || "").trim();
  const fechaCita = String(payload.fechaCita || "").trim();
  const peso = numeroValido(payload.peso);
  const estatura = numeroValido(payload.estatura);
  const calc = calcularIMC(peso, estatura);
  const datos = {
    titulo: `Cita con ${especialista || "Nutricionista"} · ${fechaCita}`,
    nombrePaciente: paciente,
    pacienteNombre: paciente,
    nombreEspecialista: especialista,
    especialista,
    motivo,
    descripcion: motivo,
    fechaCita,
    fecha: fechaCita,
    horaCita: String(payload.horaCita || "").trim(),
    estado: String(payload.estado || "Pendiente").trim(),
    prioridad: PRIORIDADES_CITA.includes(payload.prioridad) ? payload.prioridad : "Media",
    peso: peso ?? null,
    estatura: estatura ?? null,
    imc: calc ? calc.imc : null,
    categoriaImc: calc ? calc.categoria : "",
    tipoFoto: payload.fotoURL ? (payload.tipoFoto || TIPOS_FOTO_NUTRICION[0]) : "",
    fotoURL: payload.fotoURL || "",
    imagenUrl: payload.fotoURL || "",
    clinica: String(payload.clinica || "").trim(),
    direccionClinica: String(payload.direccionClinica || "").trim(),
    latitud: numeroValido(payload.latitud),
    longitud: numeroValido(payload.longitud),
    actualizadoEn: serverTimestamp(),
  };

  if (citaId) {
    await updateDoc(doc(db, COLECCION_CITAS, citaId), datos);
    return citaId;
  }
  const ref = await addDoc(collection(db, COLECCION_CITAS), { ...datos, userId: uid, creadoEn: serverTimestamp() });
  return ref.id;
}

export const cancelarCita = (citaId, motivoCancelacion = "") =>
  updateDoc(doc(db, COLECCION_CITAS, citaId), {
    estado: "Cancelada",
    motivoCancelacion: motivoCancelacion.trim(),
    canceladaEn: serverTimestamp(),
    actualizadoEn: serverTimestamp(),
  });

export const eliminarCita = (citaId) => deleteDoc(doc(db, COLECCION_CITAS, citaId));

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
