import { NavLink, useLocation } from "react-router-dom";
import { ClipboardList, FileText, HeartPulse, MapPin, Pill } from "lucide-react";

export function useMedBasePath() {
  const { pathname } = useLocation();
  return pathname.startsWith("/botiquin") ? "/botiquin" : "/medicamentos";
}

export default function MedicamentosNav() {
  const base = useMedBasePath();

  const enlaces = [
    { to: base, label: "Mi botiquín", icon: Pill, end: true },
    { to: `${base}/ficha`, label: "Ficha de emergencia", icon: HeartPulse },
    { to: `${base}/farmacias`, label: "Farmacias", icon: MapPin },
    { to: `${base}/historial`, label: "Historial de tomas", icon: ClipboardList },
    { to: `${base}/reporte-pdf`, label: "Reporte PDF", icon: FileText },
  ];

  return (
    <nav className="nutricion-subnav" aria-label="Navegación de medicamentos">
      {enlaces.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) => `nutricion-subnav-link${isActive ? " active" : ""}`}
        >
          <Icon size={16} aria-hidden="true" />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}