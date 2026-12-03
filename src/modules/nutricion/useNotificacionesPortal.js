import { useEffect, useMemo, useState } from "react";
import { collection, doc, onSnapshot, query, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { getToken, onMessage } from "firebase/messaging";
import { db, messaging } from "../../config/firebaseConfig";
import { COLECCION_CITAS, COLECCION_METAS, analizarCancelacion, fechaHoyCR, formatearFechaCita, normalizarTexto } from "./nutricionData";

const STORAGE_PREFIX = "notificaciones:leidas:";
const SYNC_EVENT = "notificaciones:leidas-actualizadas";
const COLECCION_MEDICAMENTOS = "medicamentos_usuario";
const COLECCION_TRAMITES = "tramites_comunidad";

function leerLeidas(uid) {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${uid}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function useNotificacionesPortal(uid, enabled = true) {
  const [citas, setCitas] = useState([]);
  const [medicamentos, setMedicamentos] = useState([]);
  const [tramites, setTramites] = useState([]);
  const [metas, setMetas] = useState([]);
  const [pushMsgs, setPushMsgs] = useState([]);
  const [leidas, setLeidas] = useState(() => (uid ? leerLeidas(uid) : []));
  const [permiso, setPermiso] = useState(() =>
    typeof Notification === "undefined" ? "unsupported" : Notification.permission,
  );
  const [fcmToken, setFcmToken] = useState("");
  const [estadoFcm, setEstadoFcm] = useState("");

  useEffect(() => {
    setLeidas(uid ? leerLeidas(uid) : []);
    if (!uid) return undefined;
    const sincronizar = () => setLeidas(leerLeidas(uid));
    window.addEventListener(SYNC_EVENT, sincronizar);
    return () => window.removeEventListener(SYNC_EVENT, sincronizar);
  }, [uid]);

  useEffect(() => {
    if (!uid || !enabled) return undefined;
    const escuchar = (col, setter) => onSnapshot(
      query(collection(db, col), where("userId", "==", uid)),
      (snap) => setter(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setter([]),
    );
    const unsubs = [
      escuchar(COLECCION_CITAS, setCitas),
      escuchar(COLECCION_MEDICAMENTOS, setMedicamentos),
      escuchar(COLECCION_TRAMITES, setTramites),
      escuchar(COLECCION_METAS, setMetas),
    ];
    return () => unsubs.forEach((u) => u());
  }, [uid, enabled]);

  useEffect(() => {
    if (!enabled) return undefined;
    let activo = true;
    let unsubPush;
    messaging.then((instancia) => {
      if (!activo || !instancia) return;
      unsubPush = onMessage(instancia, (payload) => {
        const titulo = payload.notification?.title || "Aviso de Costa Rica Conecta";
        const detalle = payload.notification?.body || "Tienes una nueva notificación.";
        setPushMsgs((prev) => [{
          id: `fcm-${Date.now()}`, tipo: "Aviso", urgente: true,
          titulo, detalle, fecha: "Ahora", ruta: "/salud/notificaciones",
        }, ...prev]);
      });
    });
    return () => { activo = false; unsubPush?.(); };
  }, [enabled]);

  const alertas = useMemo(() => {
    if (!uid || !enabled) return [];
    const lista = [...pushMsgs];
    const hoy = fechaHoyCR();

    citas.forEach((c) => {
      const est = normalizarTexto(c.estado || "pendiente");
      const fechaCitaVisual = c.fechaAsignada || c.fechaCita || c.fecha;
      const horaCitaVisual = c.horaAsignada || c.horaCita;
      if (["pendiente", "en revision", "en atencion"].includes(est) && fechaCitaVisual) {
        const info = analizarCancelacion(fechaCitaVisual, horaCitaVisual);
        const hora = /^\d{2}:\d{2}$/.test(String(horaCitaVisual || "")) ? horaCitaVisual : "08:00";
        const msCita = new Date(`${fechaCitaVisual}T${hora}:00-06:00`).getTime();
        const diffHoras = Number.isFinite(msCita) ? (msCita - Date.now()) / 3_600_000 : 999;
        if (diffHoras > -2 && diffHoras <= 72) {
          lista.push({
            id: `cita-${c.id}`, tipo: "Cita", urgente: info.tardia,
            titulo: `Próxima cita: ${c.doctorAsignadoNombre || c.doctorAsignado || c.nombreEspecialista || c.especialista || "Especialista"}`,
            detalle: `${formatearFechaCita(fechaCitaVisual, horaCitaVisual)} · ${c.clinica || c.tipoConsulta || "Consulta médica"}`,
            fecha: fechaCitaVisual, ruta: "/salud",
          });
        }
      }
      if (c.observacionPaciente || c.indicacionesSeguimiento) {
        lista.push({
          id: `cita-seg-${c.id}`, tipo: "Aviso", urgente: false,
          titulo: "Indicaciones del Centro de Salud Integral",
          detalle: c.observacionPaciente || c.indicacionesSeguimiento,
          fecha: fechaCitaVisual || "Reciente", ruta: "/salud",
        });
      }
    });

    medicamentos.forEach((m) => {
      const nombre = m.nombreMedicamento || m.nombre || m.medicamento || "Medicamento";
      const horario = m.horarios || m.horario || m.frecuencia;
      const stock = Number(m.cantidadDisponible ?? m.stock);
      if (horario) {
        lista.push({
          id: `med-hora-${m.id}`, tipo: "Medicamento", urgente: false,
          titulo: `Horario de toma: ${nombre}`,
          detalle: `${horario}${m.dosis ? ` · Dosis: ${m.dosis}` : ""}`,
          fecha: "Diario", ruta: "/botiquin",
        });
      }
      if (Number.isFinite(stock) && stock < 5) {
        lista.push({
          id: `med-stock-${m.id}`, tipo: "Medicamento", urgente: true,
          titulo: `Stock crítico: ${nombre}`,
          detalle: `Quedan ${stock} unidades disponibles en tu botiquín.`,
          fecha: "Urgente", ruta: "/botiquin",
        });
      }
    });

    tramites.forEach((t) => {
      if (["en revision", "en atencion", "resuelta"].includes(normalizarTexto(t.estado))) {
        lista.push({
          id: `tramite-${t.id}-${t.estado}`, tipo: "Aviso", urgente: normalizarTexto(t.estado) === "resuelta",
          titulo: `Trámite ${t.estado}: ${t.area || "Comunidad"}`,
          detalle: t.observacionPaciente || t.indicacionesSeguimiento || t.descripcion || "Tu solicitud tuvo una actualización.",
          fecha: "Trámites", ruta: `/tramites/${t.id}`,
        });
      }
    });

    const metaHoy = metas.find((m) => m.fecha === hoy);
    if (!metaHoy || (Number(metaHoy.avancePorcentaje) || 0) < 100) {
      lista.push({
        id: `agua-${hoy}`, tipo: "Aviso", urgente: false,
        titulo: "Recordatorio de hidratación diaria",
        detalle: metaHoy
          ? `Llevas ${metaHoy.avancePorcentaje || 0}% de tu meta (${metaHoy.vasosConsumidos || 0}/${metaHoy.vasosMeta || 8} vasos).`
          : "Aún no registras tus vasos de agua de hoy.",
        fecha: "Hoy", ruta: "/salud/hidratacion",
      });
    }

    return lista.map((item) => ({ ...item, leida: leidas.includes(item.id) }));
  }, [uid, enabled, pushMsgs, citas, medicamentos, tramites, metas, leidas]);

  const noLeidas = useMemo(() => alertas.filter((a) => !a.leida).length, [alertas]);

  const guardarLeidas = (ids) => {
    setLeidas(ids);
    if (uid) localStorage.setItem(`${STORAGE_PREFIX}${uid}`, JSON.stringify(ids));
    window.dispatchEvent(new CustomEvent(SYNC_EVENT));
  };

  const marcarLeida = (id) => {
    if (!leidas.includes(id)) guardarLeidas([...leidas, id]);
  };

  const marcarTodasLeidas = () => guardarLeidas([...new Set([...leidas, ...alertas.map((a) => a.id)])]);

  async function activarNotificaciones() {
    if (typeof Notification === "undefined") {
      setPermiso("unsupported");
      setEstadoFcm("Este navegador no soporta notificaciones web.");
      return;
    }
    try {
      const resultado = await Notification.requestPermission();
      setPermiso(resultado);
      if (resultado !== "granted") {
        setEstadoFcm("Permiso denegado o pendiente en el navegador.");
        return;
      }
      const instancia = await messaging;
      const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY;
      if (instancia && vapidKey && "serviceWorker" in navigator) {
        const sw = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
        const token = await getToken(instancia, { vapidKey, serviceWorkerRegistration: sw });
        if (token) {
          setFcmToken(token);
          if (uid) await updateDoc(doc(db, "usuarios", uid), { fcmToken: token, notificacionesActivas: true, actualizadoEn: serverTimestamp() });
          setEstadoFcm("Notificaciones web y token FCM activados correctamente.");
          return;
        }
      }
      setEstadoFcm("Permiso de navegador concedido (modo recordatorios locales activo).");
    } catch {
      setEstadoFcm("Permiso concedido en navegador; no se pudo obtener el token FCM remoto.");
    }
  }

  function probarNotificacion() {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    new Notification("Costa Rica Conecta · Salud", {
      body: alertas[0] ? `${alertas[0].titulo}: ${alertas[0].detalle}` : "Las notificaciones web están funcionando correctamente.",
      icon: "/img/Favicon.png",
    });
  }

  return {
    alertas, noLeidas, permiso, fcmToken, estadoFcm,
    marcarLeida, marcarTodasLeidas, activarNotificaciones, probarNotificacion,
  };
}
