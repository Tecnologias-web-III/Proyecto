import { useEffect, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { Bell } from "lucide-react";
import { useAuth } from "../../modules/auth/AuthContext";
import { useNotificacionesPortal } from "../../modules/nutricion/useNotificacionesPortal";

const enlacesCiudadanos = [
  { to: "/", label: "Inicio", end: true },
  { to: "/reportes", label: "Reportes" },
  { to: "/salud", label: "Salud" },
  { to: "/botiquin", label: "Botiquín" },
  { to: "/tramites", label: "Trámites" },
  { to: "/about", label: "Acerca de" },
];

const enlacesAdministrativos = [
  { to: "/", label: "Inicio", end: true },
  { to: "/admin", label: "Gestión Institucional" },
  { to: "/about", label: "Acerca de" },
];

export function Navbar() {
  const { user, userData, esAdmin, nombreEnte, loading, authError, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [notificacionesOpen, setNotificacionesOpen] = useState(false);
  const { alertas, noLeidas, marcarLeida, marcarTodasLeidas } = useNotificacionesPortal(
    user?.uid,
    Boolean(user && !esAdmin),
  );

  useEffect(() => {
    setMenuOpen(false);
    setAccountMenuOpen(false);
    setNotificacionesOpen(false);
  }, [location.pathname]);

  if (loading || authError || !user) return null;

  const nombre = userData?.nombre || user.displayName || user.email || "Ciudadano";
  const photoURL = userData?.photoURL || user.photoURL;
  const enlacesVisibles = esAdmin ? enlacesAdministrativos : enlacesCiudadanos;

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  return (
    <header className={`navbar${menuOpen ? " menu-open" : ""}`}>
      <div className="navbar-inner">
        <Link to="/" className="navbar-brand" aria-label="Costa Rica Conecta, inicio">
          <img src="/img/Favicon.png" alt="" className="brand-logo" />
          <span>Costa Rica Conecta</span>
        </Link>

        <button
          type="button"
          className="navbar-menu-toggle"
          aria-label={menuOpen ? "Cerrar menú de navegación" : "Abrir menú de navegación"}
          aria-expanded={menuOpen}
          aria-controls="primary-navigation"
          onClick={() => setMenuOpen((isOpen) => !isOpen)}
        >
          <span />
          <span />
          <span />
        </button>

        <nav
          className="navbar-links"
          id="primary-navigation"
          aria-label="Navegación principal"
        >
          {enlacesVisibles.map(({ to, label, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `navbar-link${isActive ? " active" : ""}`
              }
            >
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="navbar-user">
          {!esAdmin && (
            <button
              type="button"
              className="navbar-notif-btn"
              aria-label="Abrir panel de alertas y notificaciones"
              aria-expanded={notificacionesOpen}
              onClick={() => {
                setNotificacionesOpen((isOpen) => !isOpen);
                setAccountMenuOpen(false);
              }}
            >
              <Bell size={18} aria-hidden="true" />
              {noLeidas > 0 && (
                <span className="navbar-notif-badge">{noLeidas > 9 ? "9+" : noLeidas}</span>
              )}
            </button>
          )}
          <button
            type="button"
            className="navbar-profile"
            aria-label="Abrir menú de usuario"
            aria-expanded={accountMenuOpen}
            aria-haspopup="menu"
            onClick={() => {
              setAccountMenuOpen((isOpen) => !isOpen);
              setNotificacionesOpen(false);
            }}
          >
            {photoURL ? (
              <img src={photoURL} alt="" className="navbar-avatar" />
            ) : (
              <span className="navbar-avatar navbar-avatar-initial">
                {nombre.charAt(0).toUpperCase()}
              </span>
            )}
          </button>
          <span className="user-name">{nombre}</span>
          {!esAdmin && notificacionesOpen && (
            <div className="navbar-notif-menu" role="region" aria-label="Panel de alertas">
              <div className="navbar-notif-head">
                <strong>Notificaciones</strong>
                {noLeidas > 0 && (
                  <button type="button" className="navbar-notif-clear" onClick={marcarTodasLeidas}>
                    Marcar leídas
                  </button>
                )}
              </div>
              {alertas.length === 0 ? (
                <p className="navbar-notif-empty">Sin alertas recientes.</p>
              ) : (
                <ul className="navbar-notif-list">
                  {alertas.slice(0, 5).map((alerta) => (
                    <li key={alerta.id} className={alerta.leida ? "is-read" : ""}>
                      <Link to={alerta.ruta} onClick={() => marcarLeida(alerta.id)}>
                        <span className="navbar-notif-tag">{alerta.tipo}</span>
                        <strong>{alerta.titulo}</strong>
                        <small>{alerta.detalle}</small>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <Link to="/salud/notificaciones" className="navbar-notif-all">
                Ver centro de notificaciones
              </Link>
            </div>
          )}
          {accountMenuOpen && (
            <div className="navbar-account-menu" role="menu">
              <div className="navbar-account-summary">
                <strong>{nombre}</strong>
                <span>{user.email}</span>
                <span className="navbar-role-label">{nombreEnte}</span>
              </div>
              <Link to="/perfil" role="menuitem">
                Mi perfil
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="btn-logout"
                role="menuitem"
              >
                Salir
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}