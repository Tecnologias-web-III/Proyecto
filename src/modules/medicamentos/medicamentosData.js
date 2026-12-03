import {
  addDoc, collection, deleteDoc, doc, getDoc, onSnapshot, query,
  serverTimestamp, setDoc, updateDoc, where,
} from "firebase/firestore";
import { db } from "../../config/firebaseConfig";

export const COLECCION_MEDICAMENTOS = "medicamentos_usuario";

export const COLECCION_FICHAS = "fichas_emergencia";

export const COLECCION_FARMACIAS = "farmacias_locales";

export const PRESENTACIONES = ["Pastillas", "Jarabe", "Inyectable", "Gotas"];
export const FRECUENCIAS = [
  "Cada 4 horas",
  "Cada 6 horas",
  "Cada 8 horas",
  "Cada 12 horas",
  "Una vez al día",
  "Solo si es necesario",
];
export const TIPOS_SANGRE = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

export const STOCK_MINIMO = 5;

export function esStockCritico(med) {
  const cantidad = Number(med.cantidadDisponible);
  return Number.isFinite(cantidad) && cantidad < STOCK_MINIMO;
}

export function observarMedicamentos(uid, recibir, fallar) {
  if (!uid) return () => {};
  const consulta = query(collection(db, COLECCION_MEDICAMENTOS), where("userId", "==", uid));
  return onSnapshot(
    consulta,
    (snap) => {
      const lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      lista.sort((a, b) => String(a.nombre || "").localeCompare(String(b.nombre || ""), "es"));
      recibir(lista);
    },
    fallar,
  );
}

export async function obtenerMedicamento(id) {
  const snap = await getDoc(doc(db, COLECCION_MEDICAMENTOS, id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function guardarMedicamento(uid, form, id = null) {
  const datos = {
    nombre: form.nombre.trim(),
    dosis: form.dosis.trim(),
    presentacion: form.presentacion,
    frecuencia: form.frecuencia,
    horarios: form.horarios.trim(),
    cantidadDisponible: Number(form.cantidadDisponible),
    fotoURL: form.fotoURL || "",
    actualizadoEn: serverTimestamp(),
  };

  if (id) {
    await updateDoc(doc(db, COLECCION_MEDICAMENTOS, id), datos);
    return id;
  }
  const ref = await addDoc(collection(db, COLECCION_MEDICAMENTOS), {
    ...datos,
    userId: uid,
    creadoEn: serverTimestamp(),
  });
  return ref.id;
}

export function eliminarMedicamento(id) {
  return deleteDoc(doc(db, COLECCION_MEDICAMENTOS, id));
}

export function observarFicha(uid, recibir, fallar) {
  if (!uid) return () => {};
  return onSnapshot(
    doc(db, COLECCION_FICHAS, uid),
    (snap) => recibir(snap.exists() ? snap.data() : null),
    fallar,
  );
}

export function guardarFicha(uid, form) {
  return setDoc(
    doc(db, COLECCION_FICHAS, uid),
    {
      tipoSangre: form.tipoSangre,
      alergias: form.alergias.trim(),
      condiciones: form.condiciones.trim(),
      contactoNombre: form.contactoNombre.trim(),
      contactoTelefono: form.contactoTelefono.trim(),
      contactoParentesco: form.contactoParentesco.trim(),
      userId: uid,
      actualizadoEn: serverTimestamp(),
    },
    { merge: true },
  );
}

export function observarFarmacias(recibir, fallar) {
  return onSnapshot(
    collection(db, COLECCION_FARMACIAS),
    (snap) => {
      const lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      lista.sort((a, b) => String(a.nombre || "").localeCompare(String(b.nombre || ""), "es"));
      recibir(lista);
    },
    fallar,
  );
}

export async function guardarFarmacia(uid, form, id = null) {
  const datos = {
    nombre: form.nombre.trim(),
    direccion: form.direccion.trim(),
    telefono: form.telefono.trim(),
    horario: form.horario.trim(),
    latitud: form.latitud === "" ? null : Number(form.latitud),
    longitud: form.longitud === "" ? null : Number(form.longitud),
    actualizadoEn: serverTimestamp(),
  };

  if (id) {
    await updateDoc(doc(db, COLECCION_FARMACIAS, id), datos);
    return id;
  }
  const ref = await addDoc(collection(db, COLECCION_FARMACIAS), {
    ...datos,
    userId: uid,
    creadoEn: serverTimestamp(),
  });
  return ref.id;
}

export function eliminarFarmacia(id) {
  return deleteDoc(doc(db, COLECCION_FARMACIAS, id));
}

export function urlMapa(lat, lng) {
  const la = Number(lat);
  const lo = Number(lng);
  if (lat === null || lng === null || lat === "" || lng === "" || !Number.isFinite(la) || !Number.isFinite(lo)) {
    return { embed: "", externo: "" };
  }
  const d = 0.008;
  const bbox = [lo - d, la - d, lo + d, la + d].map((n) => n.toFixed(5)).join("%2C");
  return {
    embed: `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=openstreetmap&marker=${la.toFixed(5)}%2C${lo.toFixed(5)}`,
    externo: `https://www.openstreetmap.org/?mlat=${la.toFixed(5)}&mlon=${lo.toFixed(5)}#map=16/${la.toFixed(5)}/${lo.toFixed(5)}`,
  };
}