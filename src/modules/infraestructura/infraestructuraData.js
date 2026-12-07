import { addDoc, arrayUnion, collection, deleteDoc, doc, getDoc, onSnapshot, serverTimestamp, updateDoc } from "firebase/firestore";
import { db } from "../../config/firebaseConfig";

export const COLECCION_REPORTES = "reportes_infraestructura";
export const COLECCION_ESPECIALISTAS = "especialistas_nutricion";
export const CATEGORIAS_REPORTE = ["Infraestructura", "Iluminación", "Limpieza"];
export const PRIORIDADES_REPORTE = ["Baja", "Media", "Alta"];
export const SEVERIDADES_REPORTE = PRIORIDADES_REPORTE;
export const ESTADOS_REPORTE = ["Pendiente", "En Revisión", "Resuelto"];
export const ESPECIALIDADES = ["Nutrición Deportiva", "Control de Peso", "Nutrición Funcional"];
export const numero = (valor) => { if (valor === "" || valor === null || valor === undefined) return null; const n = Number(String(valor).replace(",", ".")); return Number.isFinite(n) ? n : null; };
export const fechaRegistro = (valor) => { if (!valor) return null; if (typeof valor.toDate === "function") return valor.toDate(); const f = new Date(valor); return Number.isNaN(f.getTime()) ? null : f; };
export const fechaVisible = (valor) => { const f = fechaRegistro(valor); return f ? new Intl.DateTimeFormat("es-CR", { dateStyle: "medium" }).format(f) : "Sin fecha"; };
export const esPropietarioReporte = (reporte, user) => Boolean(user?.uid && reporte?.userId === user.uid);
export const observarReportes = (recibir, fallar) => onSnapshot(collection(db, COLECCION_REPORTES), (snap) => recibir(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (fechaRegistro(b.creadoEn)?.getTime() || 0) - (fechaRegistro(a.creadoEn)?.getTime() || 0))), fallar);
export const obtenerReporte = async (id) => { const snap = await getDoc(doc(db, COLECCION_REPORTES, id)); return snap.exists() ? { id: snap.id, ...snap.data() } : null; };
export async function guardarReporte(uid, payload, reporteId = null) {
  const prioridad = payload.prioridad ?? payload.severidad;
  const datos = { titulo: String(payload.titulo || "").trim(), descripcion: String(payload.descripcion || "").trim().slice(0, 300), categoria: CATEGORIAS_REPORTE.includes(payload.categoria) ? payload.categoria : "Infraestructura", prioridad: PRIORIDADES_REPORTE.includes(prioridad) ? prioridad : "Media", estado: ESTADOS_REPORTE.includes(payload.estado) ? payload.estado : "Pendiente", fotoURL: String(payload.fotoURL || ""), imagenUrl: String(payload.fotoURL || ""), latitud: numero(payload.latitud), longitud: numero(payload.longitud), actualizadoEn: serverTimestamp() };
  if (reporteId) {
    const actual = await getDoc(doc(db, COLECCION_REPORTES, reporteId));
    if (!actual.exists() || actual.data().userId !== uid) throw new Error("Solo el usuario que creó el reporte puede editarlo.");
    await updateDoc(doc(db, COLECCION_REPORTES, reporteId), datos); return reporteId;
  }
  const ref = await addDoc(collection(db, COLECCION_REPORTES), { ...datos, userId: uid, creadoEn: serverTimestamp() }); return ref.id;
}
export async function eliminarReporte(id, uid) {
  const actual = await getDoc(doc(db, COLECCION_REPORTES, id));
  if (!actual.exists() || actual.data().userId !== uid) throw new Error("Solo el usuario que creó el reporte puede eliminarlo.");
  await deleteDoc(doc(db, COLECCION_REPORTES, id));
}
export async function confirmarIncidencia(id, uid) {
  if (!uid) throw new Error("Debes iniciar sesión para confirmar una incidencia.");
  const referencia = doc(db, COLECCION_REPORTES, id);
  const actual = await getDoc(referencia);
  if (!actual.exists()) throw new Error("El reporte ya no existe.");
  const confirmaciones = actual.data().vecinosConfirmaron || [];
  if (confirmaciones.includes(uid)) return confirmaciones;
  await updateDoc(referencia, { vecinosConfirmaron: arrayUnion(uid), actualizadoEn: serverTimestamp() });
  return [...confirmaciones, uid];
}
export const observarEspecialistas = (recibir, fallar) => onSnapshot(collection(db, COLECCION_ESPECIALISTAS), (snap) => recibir(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.nombre || "").localeCompare(String(b.nombre || ""), "es"))), fallar);
export async function guardarEspecialista(uid, payload, especialistaId = null) {
  const datos = { nombre: String(payload.nombre || "").trim(), especialidad: ESPECIALIDADES.includes(payload.especialidad) ? payload.especialidad : ESPECIALIDADES[0], contacto: String(payload.contacto || "").trim(), userId: uid, actualizadoEn: serverTimestamp() };
  if (especialistaId) { await updateDoc(doc(db, COLECCION_ESPECIALISTAS, especialistaId), datos); return especialistaId; }
  const ref = await addDoc(collection(db, COLECCION_ESPECIALISTAS), { ...datos, creadoEn: serverTimestamp() }); return ref.id;
}
export const eliminarEspecialista = (id) => deleteDoc(doc(db, COLECCION_ESPECIALISTAS, id));
