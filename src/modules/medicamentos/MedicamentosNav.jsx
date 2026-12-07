import { NavLink, useLocation } from "react-router-dom";

export function useMedBasePath() {
  const { pathname } = useLocation();
  return pathname.startsWith("/botiquin") ? "/botiquin" : "/medicamentos";
}

export default function MedicamentosNav() {
  const base = useMedBasePath();

  const enlaces = [
    { to: base, label: "Mi botiquín", end: true },
    { to: `${base}/ficha`, label: "Ficha de emergencia" },
    { to: `${base}/farmacias`, label: "Farmacias" },
    { to: `${base}/historial`, label: "Historial de tomas" },
    { to: `${base}/reporte-pdf`, label: "Reporte PDF" },
  ]; 

  return (
    <nav className="nutricion-subnav" aria-label="Navegación de medicamentos">
      {enlaces.map(({ to, label, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) => `nutricion-subnav-link${isActive ? " active" : ""}`}
        >
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}