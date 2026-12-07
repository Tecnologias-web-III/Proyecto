import { collection, doc, onSnapshot, orderBy, query, runTransaction, serverTimestamp } from "firebase/firestore";
import { db } from "../../config/firebaseConfig";

export const LIMITE_MENSAJE_CHAT = 300;

export function chatEnAtencion(caso, esCita = false) {
  return caso?.estado === "En Atención" || (
    esCita && caso?.estado === "Confirmada" &&
    [caso.asignadoAUid, caso.doctorAsignadoId, caso.doctorId].some((id) => typeof id === "string" && id.length > 0)
  );
}

export const proveedoresChat = {
  municipalidad: { nombre: "Municipalidad Cantonal", coleccion: "reportes_infraestructura", caso: "Reporte" },
  clinica: { nombre: "Centro de Salud Integral", coleccion: "citas_nutricionales", caso: "Cita" },
};

export function proveedorDeTramite(area) {
  if (area === "Infraestructura") return "municipalidad";
  if (area === "Nutrición" || area === "Farmacia") return "clinica";
  return null;
}

export function rutaChatTramite(tramite) {
  const proveedor = proveedorDeTramite(tramite.area);
  return proveedor ? `/tramites/chat/${proveedor}?tramite=${encodeURIComponent(tramite.id)}` : null;
}

export function coleccionChat(proveedor, tipo) {
  return collection(db, "chats_tramites", proveedor, tipo);
}

export function observarMensajes(referencia, recibir, fallar) {
  let dejarMensajes;
  const dejarConversacion = onSnapshot(referencia, { includeMetadataChanges: true }, (conversacion) => {
    if (conversacion.metadata.fromCache) return;
    if (!conversacion.exists()) {
      dejarMensajes?.();
      dejarMensajes = undefined;
      recibir([]);
      return;
    }
    if (!dejarMensajes) {
      dejarMensajes = onSnapshot(query(collection(referencia, "mensajes"), orderBy("fecha")), (snapshot) => {
        recibir(snapshot.docs.map((mensaje) => ({
          ...mensaje.data({ serverTimestamps: "estimate" }), id: mensaje.id,
        })));
      }, fallar);
    }
  }, (error) => {
    dejarMensajes?.();
    dejarMensajes = undefined;
    fallar(error);
  });

  return () => {
    dejarConversacion();
    dejarMensajes?.();
  };
}

export function enviarMensaje(referencia, uid, nombre, texto, esAdmin) {
  const contenido = texto.trim();
  if (!contenido || texto.length > LIMITE_MENSAJE_CHAT) {
    throw new Error(`Escribe un mensaje de hasta ${LIMITE_MENSAJE_CHAT} caracteres.`);
  }
  const mensaje = doc(collection(referencia, "mensajes"));

  return runTransaction(db, async (transaction) => {
    const chat = await transaction.get(referencia);
    if (!chat.exists()) {
      if (esAdmin) throw new Error("La conversación aún no está disponible.");
      transaction.set(referencia, { ciudadanoId: uid, ciudadanoNombre: nombre.slice(0, 120), creadoEn: serverTimestamp() });
    }
    transaction.set(mensaje, { contenido, autorId: uid, fecha: serverTimestamp() });
  });
}
