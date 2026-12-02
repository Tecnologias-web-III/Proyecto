import { useState } from "react";
import { Link } from "react-router-dom";
import { Bell, BellRing, CheckCheck } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import NutricionNav from "./NutricionNav";
import { useNotificacionesPortal } from "./useNotificacionesPortal";
import "./nutricion.css";

const ETIQUETAS_PERMISO = {
  granted: ["Concedido", "is-completed"],
  denied: ["Bloqueado", "is-cancelled"],
  default: ["Pendiente", "is-pending"],
  unsupported: ["No compatible", "is-cancelled"],
};

export default function NotificacionesCenter() {
  const { user } = useAuth();
  const [filtro, setFiltro] = useState("Todas");
  const {
    alertas, noLeidas, permiso, fcmToken, estadoFcm,
    marcarLeida, marcarTodasLeidas, activarNotificaciones, probarNotificacion,
  } = useNotificacionesPortal(user?.uid, true);

  const [textoPermiso, clasePermiso] = ETIQUETAS_PERMISO[permiso] || ETIQUETAS_PERMISO.default;
  const filtradas = alertas.filter((a) => filtro === "Todas" || a.tipo === filtro);

  return (
    <section className="page-container nutricion-page">
      <header className="nutricion-header">
        <div>
          <h1>Centro de Notificaciones Web</h1>
          <p>Configura permisos del navegador (Firebase Cloud Messaging) y consulta tus recordatorios de citas, medicamentos y avisos.</p>
        </div>
        {noLeidas > 0 && (
          <button type="button" className="btn-secondary" onClick={marcarTodasLeidas}>
            <CheckCheck size={16} aria-hidden="true" /> Marcar todas como leídas ({noLeidas})
          </button>
        )}
      </header>
      <NutricionNav />

      <section className="placeholder-card nutricion-section" style={{ borderTop: 0, paddingTop: "1.35rem" }}>
        <div className="nutricion-card-head">
          <h2><BellRing size={18} aria-hidden="true" /> Permisos y Firebase Messaging</h2>
          <span className={`nutricion-badge ${clasePermiso}`}>Estado: {textoPermiso}</span>
        </div>
        <p className="text-muted">
          Activa las notificaciones para recibir alertas en primer plano y recordatorios del portal.
          {fcmToken && ` Token FCM activo (${fcmToken.slice(0, 14)}…).`}
        </p>
        {estadoFcm && <div className="alert-success" role="status">{estadoFcm}</div>}
        <div className="nutricion-actions">
          <button type="button" className="btn-primary" onClick={activarNotificaciones}>
            <Bell size={16} aria-hidden="true" /> {permiso === "granted" ? "Actualizar suscripción FCM" : "Activar notificaciones"}
          </button>
          {permiso === "granted" && (
            <button type="button" className="btn-secondary" onClick={probarNotificacion}>
              Probar notificación en navegador
            </button>
          )}
        </div>
      </section>

      <section className="placeholder-card nutricion-section" style={{ borderTop: 0, paddingTop: "1.35rem" }}>
        <div className="nutricion-card-head">
          <h2>Alertas y recordatorios ({filtradas.length})</h2>
          <div className="nutricion-actions">
            {["Todas", "Cita", "Medicamento", "Aviso"].map((cat) => (
              <button key={cat} type="button" className={`nutricion-btn-sm${filtro === cat ? " is-active-filter" : ""}`}
                onClick={() => setFiltro(cat)}>
                {cat === "Todas" ? "Todas" : `${cat}s`}
              </button>
            ))}
          </div>
        </div>

        {!filtradas.length ? (
          <div className="nutricion-empty">No hay alertas pendientes en esta categoría.</div>
        ) : (
          <div className="nutricion-page" style={{ gap: "0.75rem" }}>
            {filtradas.map((a) => (
              <article className={`nutricion-alert-item${a.leida ? " is-read" : ""}`} key={a.id}>
                <div className="nutricion-cita-top">
                  <div className="nutricion-actions">
                    <span className={`nutricion-badge ${a.urgente ? "is-cancelled" : "is-progress"}`}>{a.tipo}</span>
                    {!a.leida && <span className="nutricion-badge is-pending">Nueva</span>}
                  </div>
                  <small className="text-muted">{a.fecha}</small>
                </div>
                <h3>{a.titulo}</h3>
                <p className="text-muted">{a.detalle}</p>
                <div className="nutricion-actions">
                  <Link to={a.ruta} className="nutricion-btn-sm" onClick={() => marcarLeida(a.id)}>Ir al módulo</Link>
                  {!a.leida && (
                    <button type="button" className="nutricion-btn-sm" onClick={() => marcarLeida(a.id)}>
                      Marcar como leída
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}
